import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { crc32, csv, xlsx } from '../werkzeuge/xlsx.mjs';
import { libreoffice } from '../werkzeuge/plattform.mjs';
import { umgebungsPfad } from '../werkzeuge/arbeitskopie.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'xlsx-'));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const ZEIT = new Date(2026, 10, 13, 9, 30, 42);

function zipLesen(buf) {
  const ende = buf.length - 22;
  assert.equal(buf.readUInt32LE(ende), 0x06054b50, 'End-of-central-directory am Ende');
  const anzahl = buf.readUInt16LE(ende + 10), groesse = buf.readUInt32LE(ende + 12), start = buf.readUInt32LE(ende + 16);
  assert.equal(start + groesse, ende, 'Zentralverzeichnis liegt direkt vor dem Ende');
  const aus = new Map();
  let p = start;
  for (let i = 0; i < anzahl; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const flags = buf.readUInt16LE(p + 8), methode = buf.readUInt16LE(p + 10), dosZeit = buf.readUInt16LE(p + 12), dosDatum = buf.readUInt16LE(p + 14);
    const crc = buf.readUInt32LE(p + 16), gepackt = buf.readUInt32LE(p + 20), roh = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), kl = buf.readUInt16LE(p + 32), lokal = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString('utf8');
    assert.equal(buf.readUInt32LE(lokal), 0x04034b50, `lokaler Kopf von ${name}`);
    const lnl = buf.readUInt16LE(lokal + 26), lel = buf.readUInt16LE(lokal + 28);
    assert.equal(buf.subarray(lokal + 30, lokal + 30 + lnl).toString('utf8'), name, 'Name im lokalen Kopf gleich');
    const daten = buf.subarray(lokal + 30 + lnl + lel, lokal + 30 + lnl + lel + gepackt);
    const entpackt = methode === 8 ? inflateRawSync(daten) : daten;
    assert.equal(entpackt.length, roh, `Größe von ${name}`);
    assert.equal(crc32(entpackt), crc, `CRC von ${name}`);
    aus.set(name, { buf: entpackt, text: entpackt.toString('utf8'), methode, flags, dosZeit, dosDatum });
    p += 46 + nl + el + kl;
  }
  assert.equal(p, ende, 'Zentralverzeichnis ganz gelesen');
  return aus;
}
const ding = (x, re) => { const g = re.exec(x); assert.ok(g, `${re} nicht gefunden in ${x.slice(0, 200)}`); return g; };

const SPALTEN = [
  { titel: 'Aussteller', art: 'text' }, { titel: 'Betrag', art: 'euro' }, { titel: 'Fällig', art: 'datum' },
  { titel: 'IBAN', art: 'text' }, { titel: 'Bezahlt', art: 'wahr' }, { titel: 'Anzahl', art: 'ganz' }, { titel: 'Menge', art: 'zahl' },
];
const ZEILEN = [
  ['Müller & Söhne <Haustechnik>', 0.1, '2026-11-28', 'AT61 1904 3002 3457 3201', false, 3, 2.5],
  ['Café "Zur Post"\nHauptplatz 1', 0.2, '2026-12-01', 'AT48 3200 0000 1234 5678', true, 12, 0.75],
  ['', null, '', undefined, null, null, null],
];
const DATEI = xlsx([{ name: 'Rechnungen', spalten: SPALTEN, zeilen: ZEILEN, summe: [1, 5] }], { titel: 'Rechnungen Stand November', autor: 'Bürohengst', zeit: ZEIT });
const TEILE = zipLesen(DATEI);

test('ZIP: eigener Leser, CRC, UTF-8-Flag, DOS-Zeit aus „zeit“', () => {
  assert.deepEqual([...TEILE.keys()], ['[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'docProps/app.xml', 'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml']);
  const k = TEILE.get('xl/styles.xml');
  assert.ok(k.flags & 0x0800, 'Bit 11 (UTF-8) gesetzt');
  assert.equal(k.methode, 8);
  assert.equal(k.dosZeit, (9 << 11) | (30 << 5) | (42 >> 1));
  assert.equal(k.dosDatum, ((2026 - 1980) << 9) | (11 << 5) | 13);
});

test('ZIP: unzip -tq meldet keinen Fehler', (t) => {
  const pfad = join(tmp, 'rechnungen.xlsx');
  writeFileSync(pfad, DATEI);
  const r = spawnSync('unzip', ['-tq', pfad], { encoding: 'utf8' });
  if (r.error) return t.skip('unzip nicht vorhanden');
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('XML: jede Datei ist wohlgeformt (xmllint, sonst python3)', (t) => {
  const hat = (b) => spawnSync(b, ['--version'], { windowsHide: true }).status === 0;
  const python = ['python3', 'python'].find(hat);
  const pruefer = hat('xmllint') ? (xml) => spawnSync('xmllint', ['--noout', '-'], { input: xml, encoding: 'utf8' })
    : python ? (xml) => spawnSync(python, ['-I', '-c', 'import sys,xml.dom.minidom as m; m.parseString(sys.stdin.buffer.read())'], { input: xml, encoding: 'utf8' }) : null;
  if (!pruefer) return t.skip('weder xmllint noch python3 vorhanden');
  const wild = zipLesen(xlsx([{ name: 'A', spalten: [{ titel: 'x\x01<&>"\'', art: 'text' }], zeilen: [['\x00\x08a\u{1F600}\uD800b￾&amp;<![CDATA[]]>\r\n]]>'], ['\t\n']] }, { name: 'B' }, {}]));
  for (const [name, d] of [...TEILE, ...wild]) {
    const r = pruefer(d.text);
    assert.equal(r.status, 0, `${name} ist nicht wohlgeformt: ${r.stderr}`);
  }
});

test('Inhalt: Umlaute, & < > " und Zeilenumbruch stehen sicher in den Zeichenketten', () => {
  const sst = TEILE.get('xl/sharedStrings.xml').text;
  assert.ok(sst.includes('Müller &amp; Söhne &lt;Haustechnik&gt;'));
  assert.ok(sst.includes('Café &quot;Zur Post&quot;\nHauptplatz 1'));
  assert.ok(sst.includes('Fällig'));
  const wild = zipLesen(xlsx([{ name: 'A', spalten: [{ titel: 'T', art: 'text' }], zeilen: [['a\x00\x01\x0B\x1Fb\tc\u{1F600}']] }])).get('xl/sharedStrings.xml').text;
  assert.ok(wild.includes('<t xml:space="preserve">ab\tc\u{1F600}</t>'), 'Steuerzeichen raus, Tab und Emoji bleiben');
});

test('Inhalt: Datum 2026-11-28 → Seriennummer 46354', () => {
  const tage = (Date.UTC(2026, 10, 28) - Date.UTC(1899, 11, 30)) / 86400000;
  assert.equal(tage, 46354);
  const blatt = TEILE.get('xl/worksheets/sheet1.xml').text;
  assert.match(blatt, /<c r="C2" s="5"><v>46354<\/v><\/c>/);
  assert.match(blatt, /<c r="C3" s="5"><v>46357<\/v><\/c>/, '1.12.2026 = 46354 + 3');
  const x = zipLesen(xlsx([{ name: 'D', spalten: [{ titel: 'd', art: 'datum' }], zeilen: [['2026-02-30'], ['1900-02-28'], ['1900-03-01'], ['morgen']] }]));
  const b = x.get('xl/worksheets/sheet1.xml').text;
  assert.match(b, /<c r="A2" t="s">/);
  assert.match(b, /<c r="A3" t="s">/);
  assert.match(b, /<c r="A4" s="5"><v>61<\/v><\/c>/, '1.3.1900 = 61 in Excel');
  assert.match(b, /<c r="A5" t="s">/);
});

test('Format: Euro, Datum, Zahl, ganz stehen im styles.xml und an den Zellen', () => {
  const st = TEILE.get('xl/styles.xml').text;
  assert.ok(st.includes('<numFmt numFmtId="164" formatCode="#,##0.00 &quot;€&quot;"/>'));
  assert.ok(st.includes('formatCode="dd\\.mm\\.yyyy"'));
  const blatt = TEILE.get('xl/worksheets/sheet1.xml').text;
  assert.match(blatt, /<c r="B2" s="4"><v>0\.1<\/v><\/c>/, 'Euro: Stil 4 (numFmt 164)');
  assert.match(blatt, /<c r="F2" s="3"><v>3<\/v><\/c>/, 'ganz: Stil 3');
  assert.match(blatt, /<c r="G2" s="2"><v>2\.5<\/v><\/c>/, 'zahl: Stil 2 (2 Nachkommastellen)');
  assert.match(st, /<xf numFmtId="4" /);
  assert.match(st, /<xf numFmtId="164" /);
});

test('Wahr/Falsch als „Ja“/„Nein“, leere Werte als leere Zellen, Mehrzeiliges bricht um', () => {
  const sst = TEILE.get('xl/sharedStrings.xml').text, blatt = TEILE.get('xl/worksheets/sheet1.xml').text;
  assert.ok(sst.includes('<t xml:space="preserve">Ja</t>') && sst.includes('<t xml:space="preserve">Nein</t>'));
  const zeile4 = ding(blatt, /<row r="4">(.*?)<\/row>/s)[1];
  assert.equal(zeile4, '', 'Zeile mit lauter leeren Werten hat keine Zellen');
  assert.match(blatt, /<c r="A3" s="6" t="s">/, 'Umbruch-Stil bei Zeilenumbruch');
});

test('Summe: aus 0.1 und 0.2 wird 0.3 (in Cent gerechnet), Formel nur in der Summenzeile', () => {
  const blatt = TEILE.get('xl/worksheets/sheet1.xml').text;
  assert.match(blatt, /<c r="B5" s="10"><f>SUM\(B2:B4\)<\/f><v>0\.3<\/v><\/c>/);
  assert.match(blatt, /<c r="F5" s="9"><f>SUM\(F2:F4\)<\/f><v>15<\/v><\/c>/);
  assert.equal((blatt.match(/<f>/g) ?? []).length, 2, 'nur die zwei Summenformeln');
  assert.match(blatt, /<c r="A5" s="7" t="s"><v>\d+<\/v><\/c>/, '„Summe“ in der ersten nicht summierten Spalte');
  assert.ok(0.1 + 0.2 !== 0.3, 'Gegenprobe: mit Kommazahlen wäre es 0.30000000000000004');
  assert.ok(!blatt.includes('0.30000'));
  const leer = zipLesen(xlsx([{ name: 'L', spalten: SPALTEN, zeilen: [], summe: [1] }, { name: 'M', spalten: SPALTEN, zeilen: [['a']], summe: [0, 99, -1, 1.5] }]));
  assert.ok(!leer.get('xl/worksheets/sheet1.xml').text.includes('<f>'));
  assert.ok(!leer.get('xl/worksheets/sheet2.xml').text.includes('<f>'));
  const neg = zipLesen(xlsx([{ name: 'N', spalten: [{ titel: 'a', art: 'euro' }], zeilen: [[-87.4], [1.005], [100]], summe: [0] }]));
  assert.match(neg.get('xl/worksheets/sheet1.xml').text, /<f>SUM\(A2:A4\)<\/f><v>13\.61<\/v>/, '-87,40 + 1,01 + 100,00 = 13,61');
});

test('Keine Formeln aus Daten: „=HYPERLINK("x")“ bleibt Text', () => {
  const x = zipLesen(xlsx([{ name: 'F', spalten: [{ titel: '=1+1', art: 'text' }, { titel: 'B', art: 'euro' }], zeilen: [['=HYPERLINK("x")', '=SUM(1)'], ['+cmd', '@x']] }]));
  const blatt = x.get('xl/worksheets/sheet1.xml').text, sst = x.get('xl/sharedStrings.xml').text;
  assert.ok(!blatt.includes('<f>'), 'keine Formel im Blatt');
  assert.ok(sst.includes('=HYPERLINK(&quot;x&quot;)') && sst.includes('=SUM(1)') && sst.includes('=1+1'));
  assert.match(blatt, /<c r="A2" t="s">/);
  assert.match(blatt, /<c r="B2" t="s">/, '„=SUM(1)“ unter Euro: passt nicht zur Art, also Text');
});

test('Blattnamen: / und über 31 Zeichen bereinigt, gleiche Namen eindeutig', () => {
  const lang = 'Rechnungen/Belege: [Stand] 2026? sehr lang * und \\ noch länger';
  const x = zipLesen(xlsx([{ name: lang }, { name: 'Abos' }, { name: 'abos' }, { name: '' }, { name: "'Frist'" }, { name: 'A'.repeat(40) }, { name: 'A'.repeat(40) }, { name: 'x'.repeat(30) + '\u{1F600}' }]));
  const wb = TEILE && x.get('xl/workbook.xml').text;
  const namen = [...wb.matchAll(/<sheet name="([^"]*)"/g)].map((g) => g[1]);
  assert.equal(namen.length, 8);
  for (const n of namen) { assert.ok(n.length > 0 && n.length <= 31, n); assert.ok(!/[\[\]:*?/\\]/.test(n), n); }
  assert.equal(namen[0], 'Rechnungen-Belege- -Stand- 2026-'.slice(0, 31).trim());
  assert.deepEqual(namen.slice(1, 5), ['Abos', 'abos (2)', 'Blatt 4', 'Frist']);
  assert.equal(namen[5], 'A'.repeat(31));
  assert.equal(namen[6], 'A'.repeat(27) + ' (2)');
  assert.equal(new Set(namen.map((n) => n.toLowerCase())).size, 8, 'alle verschieden');
  assert.ok(!/[\uD800-\uDBFF]$/.test(namen[7]), 'kein halbes Ersatzpaar am Ende');
  const dn = zipLesen(xlsx([{ name: "Hanna's Liste", spalten: [{ titel: 'a', art: 'text' }, { titel: 'b', art: 'text' }], zeilen: [['1', '2'], ['3', '4']] }])).get('xl/workbook.xml').text;
  assert.ok(dn.includes('<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">\'Hanna\'\'s Liste\'!$A$1:$B$3</definedName>'));
});

test('Aufbau: fixierte Kopfzeile, Autofilter nur über die Daten, Breiten, Kopfzeile fett und grau, Eigenschaften', () => {
  const blatt = TEILE.get('xl/worksheets/sheet1.xml').text, st = TEILE.get('xl/styles.xml').text;
  assert.ok(blatt.includes('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'));
  assert.ok(blatt.includes('<autoFilter ref="A1:G4"/>'), 'Filter bis zur letzten Datenzeile, ohne Summenzeile');
  assert.ok(blatt.includes('<dimension ref="A1:G5"/>'));
  const breiten = [...blatt.matchAll(/<col min="(\d+)" max="\d+" width="([\d.]+)" customWidth="1"\/>/g)].map((g) => Number(g[2]));
  assert.equal(breiten.length, 7);
  assert.ok(breiten.every((w) => w >= 8 && w <= 60), breiten.join());
  assert.ok(breiten[0] >= 29 && breiten[0] <= 60, 'längster Text bestimmt die Breite');
  assert.match(blatt, /<c r="A1" s="1" t="s">/);
  assert.match(st, /<fill><patternFill patternType="solid"><fgColor rgb="FFE7E6E6"\/>/);
  assert.match(st, /<xf numFmtId="0" fontId="1" fillId="2"/);
  const fest = zipLesen(xlsx([{ name: 'B', spalten: [{ titel: 'a', art: 'text', breite: 100 }, { titel: 'b', art: 'text', breite: 14.5 }], zeilen: [] }])).get('xl/worksheets/sheet1.xml').text;
  assert.ok(fest.includes('width="100"') && fest.includes('width="14.5"'), 'angegebene Breite gilt');
  const kern = TEILE.get('docProps/core.xml').text;
  assert.ok(kern.includes('<dc:title>Rechnungen Stand November</dc:title>') && kern.includes('<dc:creator>Bürohengst</dc:creator>'));
  assert.ok(kern.includes(`>${ZEIT.toISOString().slice(0, 19)}Z<`));
  const stand = zipLesen(xlsx([])), standDa = zipLesen(xlsx([{ name: 'Leer', spalten: [], zeilen: [] }]));
  assert.ok(stand.has('xl/worksheets/sheet1.xml') && standDa.has('xl/worksheets/sheet1.xml'), 'auch ohne Blätter eine gültige Mappe');
  assert.ok(!standDa.get('xl/worksheets/sheet1.xml').text.includes('autoFilter'));
});

function pythonMitOpenpyxl() {
  const kandidaten = ['python3', umgebungsPfad(join(import.meta.dirname, '..'), join('.venv', 'bin', 'python'))];
  const eigen = fileURLToPath(new URL('../.venv/bin/python', import.meta.url)); if (existsSync(eigen)) kandidaten.push(eigen);
  return kandidaten.find((p) => spawnSync(p, ['-I', '-c', 'import openpyxl'], { encoding: 'utf8' }).status === 0) ?? null;
}
const soffice = libreoffice();

test('Echter Leser: openpyxl liest Werte, Formate und Summenformel zurück', (t) => {
  const py = pythonMitOpenpyxl();
  if (!py) return t.skip('openpyxl nicht gefunden (python3 und .venv ohne openpyxl)');
  const pfad = join(tmp, 'zurueck.xlsx');
  writeFileSync(pfad, DATEI);
  const skript = `import sys, json, openpyxl
w = openpyxl.load_workbook(sys.argv[1]); b = w['Rechnungen']
f = openpyxl.load_workbook(sys.argv[1], data_only=True)['Rechnungen']
print(json.dumps({'a2': b['A2'].value, 'a3': b['A3'].value, 'b2': b['B2'].value, 'fmt': b['B2'].number_format, 'c2': str(b['C2'].value), 'cf': b['C2'].number_format,
  'e2': b['E2'].value, 'b5': b['B5'].value, 'b5v': f['B5'].value, 'a5': b['A5'].value, 'frei': b.freeze_panes, 'filter': b.auto_filter.ref, 'kopfFett': b['A1'].font.b}))`;
  const r = spawnSync(py, ['-I', '-c', skript, pfad], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const e = JSON.parse(r.stdout);
  assert.equal(e.a2, 'Müller & Söhne <Haustechnik>');
  assert.equal(e.a3, 'Café "Zur Post"\nHauptplatz 1');
  assert.equal(e.b2, 0.1);
  assert.equal(e.fmt, '#,##0.00 "€"');
  assert.ok(e.c2.startsWith('2026-11-28'), e.c2);
  assert.equal(e.cf, 'dd\\.mm\\.yyyy');
  assert.equal(e.e2, 'Nein');
  assert.equal(e.b5, '=SUM(B2:B4)');
  assert.equal(e.b5v, 0.3);
  assert.equal(e.a5, 'Summe');
  assert.equal(e.frei, 'A2');
  assert.equal(e.filter, 'A1:G4');
  assert.equal(e.kopfFett, true);
});

test('Echter Leser: LibreOffice wandelt die Datei in CSV um', (t) => {
  if (!soffice) return t.skip('LibreOffice (soffice) nicht gefunden');
  const pfad = join(tmp, 'lo.xlsx'), aus = join(tmp, 'lo-aus');
  writeFileSync(pfad, DATEI);
  const r = spawnSync(soffice, ['--headless', '--convert-to', 'csv', '--outdir', aus, pfad], { encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const text = readFileSync(join(aus, 'lo.csv'), 'utf8');
  assert.ok(text.includes('Müller & Söhne <Haustechnik>') && text.includes('28.11.2026') && text.includes('Summe'), text);
});

test('CSV: BOM, Semikolon, Komma, Datum, Anführungszeichen, \\r\\n', () => {
  const s = csv(SPALTEN, ZEILEN);
  assert.ok(s.startsWith('﻿'), 'UTF-8-BOM');
  const zeilen = s.slice(1).split('\r\n');
  assert.equal(zeilen.pop(), '', 'jede Zeile endet mit \\r\\n');
  assert.equal(zeilen[0], 'Aussteller;Betrag;Fällig;IBAN;Bezahlt;Anzahl;Menge');
  assert.equal(zeilen[1], 'Müller & Söhne <Haustechnik>;0,10;28.11.2026;AT61 1904 3002 3457 3201;Nein;3;2,50');
  assert.ok(s.includes('"Café ""Zur Post""\nHauptplatz 1";0,20;01.12.2026;AT48 3200 0000 1234 5678;Ja;12;0,75'), 'Feld mit " und Zeilenumbruch in Anführungszeichen, " verdoppelt');
  assert.ok(s.endsWith(';;;;;;\r\n'), 'leere Werte bleiben leere Felder');
  const z = csv([{ titel: 'a;b', art: 'text' }, { titel: 'E', art: 'euro' }, { titel: 'G', art: 'ganz' }], [['x;y', 87.4, 5], ['a', -3, -2], ['b', 'abc', 'x'], ['c', '1234.5', 2.5]]).slice(1).split('\r\n');
  assert.equal(z[0], '"a;b";E;G');
  assert.deepEqual(z.slice(1, 5), ['"x;y";87,40;5', 'a;-3,00;-2', 'b;abc;x', 'c;1234,50;2,50']);
  assert.equal(csv([{ titel: 'a', art: 'text' }], []), '﻿a\r\n', 'ohne Zeilen nur die Kopfzeile');
});

test('CSV: Schutz vor Formeln (= + - @ Tab, \\r am Anfang), Zahlen bleiben unberührt', () => {
  const s = csv([{ titel: 'T', art: 'text' }, { titel: 'E', art: 'euro' }], [['=HYPERLINK("x")', -5], ['+1', -0.5], ['-abc', 1], ['@SUM(A1)', 2], ['\t=x', 3], ['\r=x', 4], ['Normal', 5], ['a=b', 6]]);
  const z = s.slice(1).split('\r\n');
  assert.equal(z[1], `"'=HYPERLINK(""x"")";-5,00`);
  assert.equal(z[2], "'+1;-0,50");
  assert.equal(z[3], "'-abc;1,00");
  assert.equal(z[4], "'@SUM(A1);2,00");
  assert.equal(z[5], "'\t=x;3,00");
  assert.ok(s.includes(`"'\n=x";4,00`), 'führendes \\r bekommt ein \' davor (das \\r selbst wird zum Zeilenumbruch, das Feld daher in Anführungszeichen)');
  assert.ok(z.includes('Normal;5,00') && z.includes('a=b;6,00'));
  assert.ok(csv([{ titel: '=Titel', art: 'text' }], []).startsWith("﻿'=Titel"), 'auch in der Kopfzeile');
});
