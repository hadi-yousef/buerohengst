import { dateiLink } from './datei-link.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { freierPort } from './freier-port.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'post-rand-'));
let zaehler = 0;

let postenGesehen = [], haken = null, letzteLaenge = 0, kaputt = false;
const ersatz = createServer((req, res) => {
  let t = ''; req.on('data', (d) => { t += d; }); req.on('end', async () => {
    if (kaputt) { res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end('{"error":"Ersatz kaputt"}'); }
    if (req.url.startsWith('/v1/models')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{"data":[]}'); }
    if (!req.url.startsWith('/v1/chat/completions')) { res.writeHead(404); return res.end(); }
    const nachrichten = JSON.parse(t).messages, post = nachrichten.find((m) => m.role === 'user')?.content ?? '', schritt = nachrichten.filter((m) => m.role === 'assistant').length;
    let a = 'Fertig.';
    if (schritt === 0) {
      postenGesehen.push(post); letzteLaenge = post.length;
      await haken?.(post);
      if (/LANGSAM/.test(post)) await new Promise((r) => setTimeout(r, 250));
      a = [['einordnen', { art: 'sonstiges', dringlichkeit: 'ablegen', absender: /ABSENDER=(\S+)/.exec(post)?.[1] ?? 'Muster GmbH', kurz: 'Test.', titel: /TITEL=(.*)/.exec(post)?.[1] ?? 'Test' }]];
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const delta = typeof a === 'string' ? { content: a } : { tool_calls: a.map(([n, args], i) => ({ index: i, id: `e${i}`, type: 'function', function: { name: n, arguments: JSON.stringify(args) } })) };
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: 'assistant', ...delta } }] })}\n\n`);
    res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: typeof a === 'string' ? 'stop' : 'tool_calls' }], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\ndata: [DONE]\n\n`);
  });
});
const ersatzPort = await freierPort(); await new Promise((r) => ersatz.listen(ersatzPort, '127.0.0.1', r));
Object.assign(process.env, { ENGINE_HEUTE: '2026-11-13', ENGINE_NICHT_OEFFNEN: '1', ENGINE_BUEROHENGST_ORDNER: join(tmp, 'g'), ENGINE_MODELL_ADRESSE: `http://127.0.0.1:${ersatzPort}` });
const P = await import('../werkzeuge/post.mjs');
const G = await import('../werkzeuge/buerohengst.mjs');
const T = await import('../werkzeuge/tabellen.mjs');
const L = await import('../werkzeuge/lesen.mjs');
const S = await import('../werkzeuge/sachbearbeitung.mjs');
const { befehlPruefen, mailsHolen } = await import('../werkzeuge/imap.mjs');
test.after(() => { ersatz.close(); rmSync(tmp, { recursive: true, force: true }); });

function ablageNeu(...ordner) {
  const a = join(tmp, `a${++zaehler}`); mkdirSync(join(a, P.KORB), { recursive: true }); for (const o of ordner) mkdirSync(join(a, o), { recursive: true });
  process.env.ENGINE_ABLAGE_ORDNER = a; return a;
}
const postenAnlegen = (a, ordner, id, j) => { mkdirSync(join(a, ordner, id), { recursive: true }); writeFileSync(join(a, ordner, id, 'posten.json'), typeof j === 'string' ? j : JSON.stringify(j)); };
const legen = (a, name, inhalt, alt = true) => {
  const p = join(a, P.KORB, name); writeFileSync(p, inhalt);
  if (alt) utimesSync(p, new Date(Date.now() - 3600e3), new Date(Date.now() - 3600e3));
  return { ordner: P.KORB, id: name, pfad: p, mtimeMs: statSync(p).mtimeMs };
};
const heute = (t) => { process.env.ENGINE_HEUTE = t; };
const sperrt = (f, code = 404) => assert.throws(f, (e) => e.code === code, `${f}`);
const lesenJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const alleDateien = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? alleDateien(join(d, e.name)) : [join(d, e.name)]));

test('Namen: Umlaute und Sonderzeichen in Ordnern und Dateien, schlechte Namen werden abgelehnt', () => {
  const a = ablageNeu('Rechnungen');
  const n1 = P.ordnerNeu('Käse  Öl & Ärger – Größe 100%').id, n2 = P.ordnerNeu('Straße 日本 😀').id;
  assert.equal(n1, 'Käse Öl & Ärger – Größe 100%', 'doppelte Leerzeichen werden eins'); assert.ok(existsSync(join(a, n1)) && existsSync(join(a, n2)));
  const d = P.dateiAblegen('Rechnungen', 'Müller Größe (Kopie) #1 & Co.txt', Buffer.from('Gruß aus Wien: 12,50 €'));
  assert.equal(d.id, 'Müller Größe (Kopie) #1 & Co.txt');
  assert.deepEqual(P.suchen('müller größe'), [{ ordner: 'Rechnungen', id: d.id }], 'Suche findet den Namen mit Umlauten');
  assert.deepEqual(P.suchen('gruß wien'), [{ ordner: 'Rechnungen', id: d.id }], 'und den Inhalt');
  const v = P.verschieben('Rechnungen', d.id, n1); assert.deepEqual([v.ordner, v.id], [n1, d.id]);
  assert.ok(P.allesLesen().posten.some((p) => p.ordner === n1 && p.id === d.id), 'der Posten steht im neuen Ordner');
  for (const schlecht of ['', ' ', '.', '..', '.versteckt', 'a/b', 'a\\b', 'a:b', 'a\u0000b', 'x'.repeat(121), '../x']) {
    assert.throws(() => P.ordnerNeu(schlecht), (e) => e.code === 400, JSON.stringify(schlecht));
  }
  assert.equal(P.ordnerNeu('a\nb\tc').id, 'a b c', 'Zeilenumbruch und Tab werden zu Leerzeichen');
  assert.doesNotThrow(() => P.ordnerNeu('y'.repeat(120)), '120 Zeichen gehen');
  assert.throws(() => P.ordnerNeu(n1), (e) => e.code === 409, 'gibt es schon');
  for (const name of ['Bild.exe', 'Rechnung.pdf.exe', 'ohne-endung', '.pdf', 'a/../../b.docx.exe']) assert.throws(() => P.dateiAblegen('Rechnungen', name, Buffer.from('x')), (e) => e.code === 400, name);
  assert.throws(() => P.dateiAblegen('Rechnungen', 'leer.txt', Buffer.alloc(0)), (e) => e.code === 400, 'leere Datei');
});

test('Namen: Titel mit Länge, Leerzeichen und Emoji am Rand ergeben einen Ordner, den die Ablage wiederfindet', () => {
  const a = ablageNeu('Rechnungen'); let i = 0;
  const ablegen = (titel) => { const id = `d${++i}.txt`; writeFileSync(join(a, P.KORB, id), 'x'); return P.postenAblegen({ ordner: P.KORB, id, nach: 'Rechnungen', felder: { titel, eingang: '2026-11-13T10:00' } }); };
  const faelle = { 'Leerzeichen genau an der Schnittstelle': `${'a'.repeat(78)} bbbbbbbb`, 'Emoji in der Mitte geschnitten': `${'a'.repeat(78)}😀😀`, 'nur Punkte': '....', 'nur Leerzeichen': '   ',
    'Doppelpunkt und Schrägstrich': 'Rechnung 5: 12/2026 \\ neu', 'Umlaute 200 Zeichen': 'Größe Ärger '.repeat(20), 'Steuerzeichen': 'a\u0007b\nc' };
  for (const [was, titel] of Object.entries(faelle)) {
    const r = ablegen(titel);
    assert.ok(P.nameOk(r.id), `${was}: Name „${JSON.stringify(r.id)}“ ist ein gültiger Name`);
    assert.ok(P.postenEinzeln(r.ordner, r.id), `${was}: Posten wird wiedergefunden`);
    assert.ok(P.allesLesen().posten.some((p) => p.id === r.id), `${was}: Posten steht in der Übersicht`);
    assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(r.id), `${was}: kein halbes Emoji im Namen`);
    assert.ok(r.id.length <= 90 + 4, `${was}: Name nicht zu lang`);
  }
});

test('Gleichnamige Dateien: nichts wird überschrieben, es wird durchgezählt (Hinzufügen, Verschieben, Ablegen)', () => {
  const a = ablageNeu('Rechnungen', 'Privat');
  const ids = ['eins', 'zwei', 'drei'].map((t) => P.dateiAblegen('Rechnungen', 'Scan.txt', Buffer.from(t)).id);
  assert.deepEqual(ids, ['Scan.txt', 'Scan 2.txt', 'Scan 3.txt']);
  assert.deepEqual(ids.map((i) => readFileSync(join(a, 'Rechnungen', i), 'utf8')), ['eins', 'zwei', 'drei']);
  assert.equal(P.dateiAblegen('Rechnungen', 'SCAN.TXT', Buffer.from('gross')).id.toLowerCase(), 'scan 4.txt', 'andere Schreibweise ist auf dem Mac derselbe Name');
  P.dateiAblegen('Privat', 'Scan.txt', Buffer.from('privat'));
  const v = P.verschieben('Rechnungen', 'Scan.txt', 'Privat');
  assert.notEqual(v.id, 'Scan.txt'); assert.equal(readFileSync(join(a, 'Privat', 'Scan.txt'), 'utf8'), 'privat', 'die Datei im Ziel bleibt'); assert.equal(readFileSync(join(a, 'Privat', v.id), 'utf8'), 'eins');
  const titel = { titel: 'Rechnung Muster', eingang: '2026-11-13T09:00' }, namen = [];
  for (const n of ['p1.txt', 'p2.txt']) { writeFileSync(join(a, P.KORB, n), n); namen.push(P.postenAblegen({ ordner: P.KORB, id: n, nach: 'Rechnungen', felder: { ...titel } }).id); }
  assert.deepEqual(namen, ['2026-11-13 Rechnung Muster', '2026-11-13 Rechnung Muster 2']);
  assert.equal(readFileSync(join(a, 'Rechnungen', namen[1], 'p2.txt'), 'utf8'), 'p2.txt');
});

test('Pfade: „..“, absolute Pfade und Verknüpfungen führen nie aus der Ablage hinaus', (t) => {
  const a = ablageNeu('Rechnungen', 'Privat'), aussen = join(tmp, `aussen${zaehler}`);
  postenAnlegen(aussen, 'Fremd', 'geheim', { titel: 'Fremdes Geheimnis', stand: 'neu' }); writeFileSync(join(aussen, 'Fremd', 'geheim', 'daten.pdf'), 'PDF'); writeFileSync(join(aussen, 'frei.txt'), 'nicht von hier');
  postenAnlegen(a, 'Rechnungen', 'eigen', { titel: 'Eigen', datei: '../../../frei.txt' });
  symlinkSync(join(aussen, 'Fremd'), join(a, 'Verknuepft'), process.platform === 'win32' ? 'junction' : 'dir'); symlinkSync(join(aussen, 'Fremd', 'geheim'), join(a, 'Rechnungen', 'Verknuepfter Posten'), process.platform === 'win32' ? 'junction' : 'dir'); dateiLink(t, join(aussen, 'frei.txt'), join(a, 'Rechnungen', 'Verknuepft.txt'));
  const bose = ['..', '../Rechnungen', '../..', '/', '/etc', aussen, `${aussen}/Fremd`, '..\\x', './', 'Rechnungen/..', 'Rechnungen/eigen', '%2e%2e', '..%2fRechnungen', '\u0000'];
  for (const o of bose) for (const i of ['eigen', '..', '../eigen', 'geheim', '/etc/passwd', `${aussen}/Fremd/geheim`, '']) {
    const was = `${JSON.stringify(o)} / ${JSON.stringify(i)}`;
    assert.equal(P.postenEinzeln(o, i), null, was); assert.equal(P.postenDatei(o, i), null, was); assert.equal(P.postenOriginal(o, i), null, was);
    sperrt(() => P.verschieben(o, i, 'Privat'), 404); sperrt(() => P.standSetzen(o, i, 'erledigt'), 404); sperrt(() => P.verdachtSetzen(o, i, 'x'), 404);
  }
  for (const nach of bose) sperrt(() => P.verschieben('Rechnungen', 'eigen', nach), 404);
  assert.ok(existsSync(join(a, 'Rechnungen', 'eigen')), 'der Posten blieb liegen');
  assert.equal(P.postenDatei('Rechnungen', 'eigen'), null, '„datei“ mit ../ in posten.json wird nicht geöffnet');
  assert.equal(P.postenEinzeln('Verknuepft', 'geheim'), null); assert.equal(P.postenEinzeln('Rechnungen', 'Verknuepfter Posten'), null); assert.equal(P.postenEinzeln('Rechnungen', 'Verknuepft.txt'), null);
  assert.equal(P.postenOriginal('Rechnungen', 'Verknuepft.txt'), null);
  const d = P.allesLesen(); assert.ok(!d.ordner.some((o) => o.name === 'Verknuepft'), 'ein verknüpfter Ordner ist kein Ordner der Ablage'); assert.deepEqual(d.posten.map((p) => p.id), ['eigen']);
  assert.deepEqual(P.loseDateien(), [], 'eine verknüpfte Datei wird nicht gelesen');
  sperrt(() => P.dateiAblegen('Verknuepft', 'a.txt', Buffer.from('x')), 404); sperrt(() => P.dateiAblegen('..', 'a.txt', Buffer.from('x')), 404);
  assert.ok(!existsSync(join(aussen, 'Fremd', 'a.txt')), 'nichts landete außerhalb');
  const x = P.dateiAblegen('Privat', '../../../../evil.txt', Buffer.from('x')); assert.equal(x.id, 'evil.txt'); assert.ok(existsSync(join(a, 'Privat', 'evil.txt')) && !existsSync(join(tmp, 'evil.txt')));
  const y = P.dateiAblegen('Privat', `${aussen}/absolut.txt`, Buffer.from('x')); assert.equal(y.id, 'absolut.txt'); assert.ok(!existsSync(join(aussen, 'absolut.txt')));
  assert.equal(P.nameOk('../x'), false); assert.equal(P.nameOk('x/..'), false);
});

test('Pfade über die Schnittstelle: „..“ und absolute Pfade in der Anfrage geben 404 oder 400, nie Fremdes', async () => {
  const a = ablageNeu('Rechnungen', 'Privat'); postenAnlegen(a, 'Rechnungen', 'eigen', { titel: 'Eigen' });
  const aussen = join(tmp, 'aussen-api'); postenAnlegen(aussen, 'Fremd', 'geheim', { titel: 'Fremdes Geheimnis' });
  const aufruf = async (methode, pfad, o) => {
    const res = { code: null, body: '', writeHead(c) { this.code = c; }, end(b) { this.body = String(b ?? ''); } };
    const req = methode === 'GET' ? { method: 'GET', headers: {} } : Object.assign(Readable.from([Buffer.from(typeof o === 'string' ? o : JSON.stringify(o ?? {}))]), { method: 'POST', headers: {} });
    await P.postApi(req, res, new URL(`http://x${pfad}`), { eigeneSeite: () => true, vonHier: () => true }); return res;
  };
  for (const [o, i] of [['..', 'x'], ['../Fremd', 'geheim'], [aussen, 'x'], ['Rechnungen', '../Rechnungen/eigen'], ['Rechnungen', `${aussen}/Fremd/geheim`]]) {
    const r = await aufruf('GET', `/api/app/post/posten?ordner=${encodeURIComponent(o)}&id=${encodeURIComponent(i)}`); assert.equal(r.code, 404, `${o} ${i}`); assert.ok(!r.body.includes('Fremdes'));
    const s = await aufruf('GET', `/api/app/post/seite?ordner=${encodeURIComponent(o)}&id=${encodeURIComponent(i)}`); assert.equal(s.code, 404);
    const v = await aufruf('POST', '/api/app/post/verschieben', { ordner: o, id: i, nach: 'Privat' }); assert.ok([400, 404].includes(v.code), `verschieben ${v.code}`);
    const f = await aufruf('POST', '/api/app/post/oeffnen', { ordner: o, id: i }); assert.equal(f.code, 404);
  }
  assert.equal((await aufruf('POST', '/api/app/post/verschieben', { ordner: 'Rechnungen', id: 'eigen', nach: '../Fremd' })).code, 404);
  assert.equal((await aufruf('POST', '/api/app/post/ordner', { name: '../neu' })).code, 400); assert.ok(!existsSync(join(dirname(a), 'neu')));
  assert.equal((await aufruf('POST', '/api/app/post/hinzufuegen?ordner=..&name=x.txt', 'x')).code, 404);
  const hin = await aufruf('POST', '/api/app/post/hinzufuegen?ordner=Privat&name=..%2F..%2Fa.txt', 'x'); assert.equal(hin.code, 200); assert.ok(existsSync(join(a, 'Privat', 'a.txt')) && !existsSync(join(dirname(a), 'a.txt')));
  assert.equal((await aufruf('POST', '/api/app/post/stand', '{kaputt')).code, 400, 'kein JSON');
  assert.equal((await aufruf('POST', '/api/app/post/stand', { ordner: 'Rechnungen', id: 'eigen', stand: 'quatsch' })).code, 400);
});

test('Kaputte posten.json und Müll in den Feldern: die Übersicht fällt nie um, Standardwerte greifen', () => {
  const a = ablageNeu('Rechnungen');
  postenAnlegen(a, 'Rechnungen', 'abgeschnitten', '{"titel": "Halb'); postenAnlegen(a, 'Rechnungen', 'array', '[1,2]'); postenAnlegen(a, 'Rechnungen', 'null', 'null'); postenAnlegen(a, 'Rechnungen', 'leer', '');
  postenAnlegen(a, 'Rechnungen', 'muell', { titel: { a: 1 }, absender: ['x', 'y'], art: 'quatsch', quelle: 7, stand: 'xyz', eingang: 'gestern', datum: '2026-02-30', worum: 12,
    betraege: ['x', null, 5, { betrag: 'abc' }, { betrag: '1e3' }, { betrag: 10, faellig: '2026-02-30', iban: 5, waehrung: 'euro!!!', rhythmus: 'taeglich', art: 'quatsch' }, { betrag: '12,50', faellig: '2026-11-20' }, { betrag: -3, art: 'gutschrift' }],
    fristen: 'nein', termine: [{ datum: 20261113 }, { datum: '2026-13-01' }, { datum: '2026-11-14', uhr: '25:99' }], anhaenge: 'x', entwurf: 'text', doppelt: 'ja', sha256: 7, buerohengst: 'x', protokoll: 'x' });
  const d = P.ablageLesen(); assert.deepEqual(d.posten.map((p) => p.id), ['muell'], 'kaputte Dateien fehlen in der Übersicht, bringen sie aber nicht zu Fall');
  const m = d.posten[0];
  assert.notEqual(m.titel, '[object Object]', 'ein Objekt ist kein Titel'); assert.equal(m.titel, 'muell'); assert.equal(m.art, null); assert.equal(m.stand, 'gelesen'); assert.equal(m.quelle, null);
  assert.deepEqual(m.betraege.map((b) => [b.betrag, b.faellig, b.art, b.rhythmus, b.waehrung]), [[10, null, 'rechnung', 'einmalig', 'EUR'], [12.5, '2026-11-20', 'rechnung', 'einmalig', 'EUR'], [-3, null, 'gutschrift', 'einmalig', 'EUR']]);
  assert.deepEqual(m.termine.map((t) => [t.datum, t.uhr]), [['2026-11-14', null]]);
  assert.ok(P.postenEinzeln('Rechnungen', 'muell')); assert.doesNotThrow(() => P.suchen('muell')); assert.doesNotThrow(() => T.tabelle('rechnungen'));
});

test('Leere, kaputte und falsch benannte Dateien: gelistet, lesbar ohne Absturz, ohne Text bleibt es im Korb mit Hinweis', async () => {
  const a = ablageNeu('Rechnungen');
  const dateien = { 'leer.pdf': '', 'leer.eml': '', 'leer.txt': '', 'text-als.pdf': 'Das ist Text und kein PDF.', 'binaer.eml': Buffer.from([0xff, 0xfe, 0, 1, 2, 0xc3, 0x28]), 'latin1.txt': Buffer.from('Gr\xfc\xdfe von der Hausverwaltung', 'latin1'),
    'bom.txt': Buffer.from('﻿Rechnung 12,50 EUR', 'utf8'), 'kaputt.docx': 'kein Word', 'html-als.eml': '<html><body><p>Hallo</p></body></html>' };
  for (const [n, d] of Object.entries(dateien)) writeFileSync(join(a, P.KORB, n), d);
  const liste = P.allesLesen().posten.map((p) => p.id).sort(); assert.deepEqual(liste, Object.keys(dateien).sort(), 'alle gelistet');
  for (const n of Object.keys(dateien)) assert.doesNotThrow(() => P.postenEinzeln(P.KORB, n), n);
  for (const n of Object.keys(dateien)) { const r = await L.lesen(join(a, P.KORB, n)); assert.equal(typeof r.text, 'string', n); assert.ok(Array.isArray(r.hinweise), n); }
  assert.equal((await L.lesen(join(a, P.KORB, 'latin1.txt'))).text, 'Grüße von der Hausverwaltung', 'altes Windows-Latin-1');
  assert.equal((await L.lesen(join(a, P.KORB, 'bom.txt'))).text, 'Rechnung 12,50 EUR', 'ein BOM am Anfang wird entfernt');
  const pdf = await L.lesen(join(a, P.KORB, 'text-als.pdf')); assert.equal(pdf.text, ''); assert.ok(pdf.hinweise.length, 'ein PDF, das keines ist, bekommt einen Hinweis');
  postenGesehen = [];
  const f = { ordner: P.KORB, id: 'text-als.pdf', pfad: join(a, P.KORB, 'text-als.pdf'), mtimeMs: 0 };
  const r = await G.probeLesen(f); assert.equal(r.ordner, P.KORB); assert.equal(postenGesehen.length, 0, 'das Modell wurde nicht gefragt');
  const j = lesenJson(join(a, P.KORB, r.id, 'posten.json')); assert.match(j.braucht, /keinen Text/); assert.equal(j.original, 'text-als.pdf'); assert.ok(existsSync(join(a, P.KORB, r.id, 'text-als.pdf')), 'das Original ist erhalten');
});

test('Sehr lange Texte: Übersicht bleibt klein und schnell, das Modell bekommt Anfang und Ende, posten.json höchstens 50 000 Zeichen', async () => {
  const a = ablageNeu('Rechnungen');
  const lang = `ANFANG${'x'.repeat(300000)}ENDE`, k = L.kuerzen(lang);
  assert.ok(k.length < L.ZEICHEN_ANFANG + L.ZEICHEN_ENDE + 100); assert.ok(k.startsWith('ANFANG') && k.endsWith('ENDE')); assert.match(k, /Zeichen ausgelassen/); assert.equal(L.kuerzen('kurz'), 'kurz'); assert.equal(L.kuerzen(null), '');
  writeFileSync(join(a, P.KORB, 'Riesig.txt'), `${'Zeile mit Text 12,50 EUR\n'.repeat(120000)}`);
  postenAnlegen(a, 'Rechnungen', 'gross', { titel: 'T'.repeat(10000), absender: 'A'.repeat(5000), worum: 'W'.repeat(5000), text: `Anfang gross\n${'y'.repeat(5e6)}`, betraege: [{ betrag: 12.5, faellig: '2026-11-20', stelle: 'S'.repeat(9000) }] });
  const t0 = Date.now(), d = P.ablageLesen(), dauer = Date.now() - t0;
  assert.ok(dauer < 3000, `Übersicht dauerte ${dauer} ms`); const s = JSON.stringify(d); assert.ok(s.length < 20000, `Übersicht ist ${s.length} Zeichen lang`);
  const g = d.posten.find((p) => p.id === 'gross'); assert.equal(g.titel.length, 160); assert.equal(g.absender.length, 80); assert.equal(g.worum.length, 300);
  const e = P.postenEinzeln('Rechnungen', 'gross'); assert.ok(e.zeilen.length <= 400 && e.zeilen.every((z) => z.t.length <= 50000)); assert.ok(JSON.stringify(e).length < 60000 + 1000, 'ein Posten schickt höchstens 50 000 Zeichen Text');
  assert.deepEqual(P.suchen('anfang gross'), [{ ordner: 'Rechnungen', id: 'gross' }]);
  postenGesehen = [];
  const r = await G.probeLesen({ ordner: P.KORB, id: 'Riesig.txt', pfad: join(a, P.KORB, 'Riesig.txt'), mtimeMs: 0 });
  assert.ok(letzteLaenge < 17000 + 40000, `das Modell bekam ${letzteLaenge} Zeichen`); const j = lesenJson(join(a, r.ordner, r.id, 'posten.json')); assert.equal(j.text.length, 50000);
});

test('Doppeltes: gleicher Inhalt mit anderem Namen wird erkannt und zählt nicht doppelt; ein Zeichen Unterschied ist kein Doppeltes', async () => {
  const a = ablageNeu('Rechnungen', 'Privat'); const inhalt = 'Von: Muster GmbH <r@muster.example>\nRechnung 87,40 EUR bis 28.11.2026 TITEL=Strom\n';
  const r1 = await G.probeLesen(legen(a, 'Strom.txt', inhalt)), r2 = await G.probeLesen(legen(a, 'Kopie von Strom (2) – Größe.txt', inhalt));
  assert.equal(r2.ordner, r1.ordner); const j2 = lesenJson(join(a, r2.ordner, r2.id, 'posten.json'));
  assert.deepEqual(j2.doppelt, { ordner: r1.ordner, id: r1.id }); assert.match(j2.braucht, /liegt schon/);
  const r3 = await G.probeLesen(legen(a, 'Strom Nachdruck.txt', `${inhalt} `)); assert.equal(lesenJson(join(a, r3.ordner, r3.id, 'posten.json')).doppelt, null, 'ein Leerzeichen mehr ist ein anderes Schriftstück');
  assert.equal(P.gleichesSchriftstueck(null), null); assert.equal(P.gleichesSchriftstueck('0'.repeat(64)), null);
  assert.equal(P.sha256(join(a, r1.ordner, r1.id, 'Strom.txt')).length, 64);
});

test('Doppeltes: wird das Original gelöscht oder verschoben, verschwindet die Kopie nicht aus den Tabellen', () => {
  const a = ablageNeu('Rechnungen', 'Privat'); heute('2026-11-13');
  const sha = 'a'.repeat(64), rechnung = (extra = {}) => ({ titel: 'Strom', absender: 'Muster GmbH', eingang: '2026-11-12T10:00', stand: 'neu', sha256: sha, betraege: [{ art: 'rechnung', betrag: 87.4, faellig: '2026-11-28' }], ...extra });
  postenAnlegen(a, 'Rechnungen', 'original', rechnung()); postenAnlegen(a, 'Rechnungen', 'kopie', rechnung({ doppelt: { ordner: 'Rechnungen', id: 'original' } }));
  assert.equal(T.tabelle('rechnungen').summen[0].wert, 87.4, 'beide da: einmal gezählt');
  renameSync(join(a, 'Rechnungen', 'original'), join(a, 'Privat', 'original'));
  assert.equal(T.tabelle('rechnungen').summen[0].wert, 87.4, 'Original verschoben: weiter einmal');
  rmSync(join(a, 'Privat', 'original'), { recursive: true });
  const r = T.tabelle('rechnungen'); assert.equal(r.summen[0].wert, 87.4, 'Original gelöscht: die Kopie zählt wieder'); assert.equal(r.zeilen.length, 1);
  assert.equal(P.allesLesen().posten[0].offenZahl, 1);
  postenAnlegen(a, 'Rechnungen', 'kopie2', rechnung({ eingang: '2026-11-13T08:00', doppelt: { ordner: 'Rechnungen', id: 'weg' } }));
  assert.equal(T.tabelle('rechnungen').summen[0].wert, 87.4, 'zwei Kopien ohne Original: einmal');
});

test('Verschieben und Löschen, während Bürohengst liest: kein halber Posten, die Datei bleibt, wo Nutzer sie hingelegt hat', async () => {
  const a = ablageNeu('Rechnungen'); let weg = null;
  haken = async (post) => { const m = /DATEI=(.*)/.exec(post); if (m && weg) weg(m[1]); };
  try {
    const f1 = legen(a, 'Verschoben.txt', `Rechnung ABSENDER=Muster TITEL=Verschoben\nDATEI=${join(a, P.KORB, 'Verschoben.txt')}`);
    weg = (p) => { weg = null; renameSync(p, join(a, 'Rechnungen', basename(p))); };
    await assert.rejects(G.probeLesen(f1), (e) => e.code === 404, 'die Datei gibt es im Korb nicht mehr');
    assert.ok(existsSync(join(a, 'Rechnungen', 'Verschoben.txt')), 'sie liegt, wo Nutzer sie hingelegt hat'); assert.deepEqual(readdirSync(join(a, P.KORB)), [], 'kein halber Ordner im Korb'); assert.deepEqual(readdirSync(join(a, 'Rechnungen')), ['Verschoben.txt']);
    const r = await G.probeLesen({ ordner: 'Rechnungen', id: 'Verschoben.txt', pfad: join(a, 'Rechnungen', 'Verschoben.txt'), mtimeMs: 0 }); assert.equal(r.ordner, 'Rechnungen', 'bleibt im Ordner, den Nutzer gewählt hat');
    const f2 = legen(a, 'Geloescht.txt', `Rechnung ABSENDER=Muster TITEL=Geloescht\nDATEI=${join(a, P.KORB, 'Geloescht.txt')}`);
    weg = (p) => { weg = null; rmSync(p); };
    await assert.rejects(G.probeLesen(f2), (e) => e.code === 404); assert.deepEqual(readdirSync(join(a, P.KORB)), []); assert.ok(!readdirSync(join(a, 'Rechnungen')).some((n) => /Geloescht/.test(n)), 'kein Posten aus einer gelöschten Datei');
  } finally { haken = null; }
});

test('Gleichzeitige Aufträge: „Jetzt lesen“ mehrfach hintereinander liest jede Datei genau einmal, auch beim Neu-Lesen', async () => {
  const a = ablageNeu('Rechnungen'); postenGesehen = [];
  for (let i = 1; i <= 4; i++) legen(a, `Post ${i} Größe.txt`, `LANGSAM Brief Nr. ${i} ABSENDER=Muster${i} TITEL=Brief ${i}`);
  G.jetztLesen(); G.jetztLesen(); G.jetztLesen(); assert.equal(G.jetztLesen().ok, true);
  for (let i = 0; i < 200 && (P.loseDateien().length || G._zustand.laeuft); i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(P.loseDateien().length, 0, 'alles gelesen'); assert.equal(G._zustand.laeuft, false);
  assert.equal(postenGesehen.length, 4, `das Modell sah ${postenGesehen.length} Posten`); assert.equal(new Set(postenGesehen).size, 4, 'jeder Brief genau einmal');
  const posten = P.allesLesen().posten; assert.equal(posten.length, 4); assert.equal(new Set(posten.map((p) => p.id)).size, 4);
  postenGesehen = []; const [p1, p2] = posten;
  G.jetztLesen({ ordner: p1.ordner, id: p1.id }); G.jetztLesen({ ordner: p1.ordner, id: p1.id }); G.jetztLesen({ ordner: p2.ordner, id: p2.id }); G.jetztLesen();
  for (let i = 0; i < 200 && (G._zustand.auftraege.length || G._zustand.laeuft); i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(postenGesehen.length, 3, 'zwei Aufträge für p1, einer für p2'); assert.equal(P.allesLesen().posten.length, 4, 'keine Posten dazu oder weg');
  for (const p of P.allesLesen().posten) assert.ok(lesenJson(join(a, p.ordner, p.id, 'posten.json')).protokoll.length >= 1);
  assert.throws(() => G.jetztLesen({ ordner: 'Rechnungen', id: 'gibt es nicht.txt' }), (e) => e.code === 404);
  assert.throws(() => G.jetztLesen({ ordner: '..', id: 'x' }), (e) => e.code === 404);
});

test('Ein Fehler des Modells ist kein Fehler der Datei: sie bleibt im Korb liegen und wird danach normal gelesen', async () => {
  const a = ablageNeu('Rechnungen'); postenGesehen = [];
  const f = legen(a, 'Modellfehler.txt', 'Brief ABSENDER=Muster TITEL=Modellfehler');
  kaputt = true; try { await assert.rejects(G.probeLesen(f), /Ersatz kaputt|Modell/); } finally { kaputt = false; }
  assert.ok(existsSync(f.pfad), 'Datei liegt noch im Korb'); assert.deepEqual(readdirSync(join(a, P.KORB)), ['Modellfehler.txt']);
  const r = await G.probeLesen(f); assert.ok(r.titel === 'Modellfehler'); assert.ok(!existsSync(f.pfad));
});

test('Rückweg über das Protokoll: jeder Schritt steht mit Von, Nach und Name darin und lässt sich damit zurückgehen', async () => {
  const a = ablageNeu('Rechnungen', 'Privat', 'Bank');
  const r = await G.probeLesen(legen(a, 'Rückweg Größe.txt', 'Brief ABSENDER=Muster TITEL=Rückweg Brief'));
  const protokoll = () => readFileSync(join(a, '.protokoll.jsonl'), 'utf8').trim().split('\n').map((z) => JSON.parse(z));
  const ab = protokoll().find((e) => e.was === 'abgelegt'); assert.deepEqual([ab.von, ab.nach, ab.id, ab.neu], [P.KORB, r.ordner, 'Rückweg Größe.txt', r.id]);
  assert.ok(existsSync(join(a, ab.nach, ab.neu, ab.id)), 'das Original liegt dort, wo das Protokoll es nennt');
  const vorher = alleDateien(a).map((p) => p.slice(a.length)).sort();
  const v1 = P.verschieben(r.ordner, r.id, 'Privat'), v2 = P.verschieben('Privat', v1.id, 'Bank');
  const prot = protokoll().filter((e) => e.was === 'verschoben'); assert.deepEqual(prot.map((e) => [e.von, e.nach, e.id, e.neu]), [[r.ordner, 'Privat', r.id, v1.id], ['Privat', 'Bank', v1.id, v2.id]]);
  for (const e of [...prot].reverse()) P.verschieben(e.nach, e.neu, e.von);
  assert.deepEqual(alleDateien(a).map((p) => p.slice(a.length)).filter((p) => !/[\\/]\./.test(p)).sort(), vorher.filter((p) => !/[\\/]\./.test(p)), 'danach liegt alles wie vorher (posten.json bekam nur Protokollzeilen dazu, keine neuen Dateien)');
  const j = lesenJson(join(a, r.ordner, r.id, 'posten.json')); assert.ok(j.protokoll.filter((x) => /nach „/.test(x.was)).length >= 4, 'auch das Schriftstück selbst hält die Wege fest');
  for (const k of Object.keys(P.regeln())) P.regelWeg(k);
  assert.equal(P.verschieben(r.ordner, r.id, 'Bank', 'Bürohengst').gelernt, null); assert.deepEqual(P.regeln(), {});
  assert.equal(P.verschieben('Bank', r.id, 'Privat').gelernt, 'Muster'); assert.ok(Object.keys(P.regeln()).length >= 1);
  P.verdachtSetzen('Privat', r.id, 'Sieht falsch aus'); P.regelWeg('Muster'); assert.equal(P.verschieben('Privat', r.id, 'Bank').gelernt, null, 'Verdächtiges lernt nichts'); assert.deepEqual(P.regeln(), {});
  P.ordnerNeu('Verdächtig', { art: 'betrug' }); P.verdachtSetzen('Bank', r.id, null); assert.equal(P.verschieben('Bank', r.id, 'Verdächtig').gelernt, null, 'der rote Ordner lernt nichts');
  assert.equal(P.verschieben('Verdächtig', r.id, P.KORB).gelernt, null, 'der Eingangskorb lernt nichts');
});

test('Lernen: gleiche Schlüssel trotz Rechtsform und Schreibweise; eine Regel auf einen gelöschten Ordner wird übergangen; ohne Absender keine Regel', () => {
  const a = ablageNeu('Rechnungen', 'Wohnung');
  assert.equal(P.absenderSchluessel('Stadtwerke Talheim GmbH'), P.absenderSchluessel('STADTWERKE  TALHEIM')); assert.equal(P.absenderSchluessel('Müller & Söhne KG'), 'müller söhne');
  assert.equal(P.absenderSchluessel('Rechnung@Stadtwerke-Talheim.example'), 'rechnung@stadtwerke talheim.example'); assert.equal(P.absenderSchluessel(null), '');
  postenAnlegen(a, 'Wohnung', 'x', { titel: 'X', absender: 'Müller & Söhne KG', absender_zeile: 'info@mueller.example' });
  assert.equal(P.regelLernen(lesenJson(join(a, 'Wohnung', 'x', 'posten.json')), 'Wohnung'), 'Müller & Söhne KG');
  assert.equal(P.ordnerFuer({ art: 'rechnung', absender: 'MÜLLER & SÖHNE', absender_zeile: null }).ordner, 'Wohnung'); assert.equal(P.ordnerFuer({ art: 'rechnung', absender: 'Fremde AG', absender_zeile: 'INFO@MUELLER.EXAMPLE' }).ordner, 'Wohnung', 'auch über die Mail-Adresse');
  rmSync(join(a, 'Wohnung'), { recursive: true }); const o = P.ordnerFuer({ art: 'rechnung', absender: 'Müller & Söhne KG' }); assert.notEqual(o.ordner, 'Wohnung'); assert.ok(existsSync(join(a, o.ordner)), 'der Ordner wird angelegt, wenn es ihn nicht gibt');
  assert.equal(P.regelLernen({ absender: null, absender_zeile: null }, 'Rechnungen'), null); assert.equal(P.regelLernen({ absender: 'AG' }, 'Rechnungen'), null, 'zu kurzer Schlüssel');
  assert.equal(P.ordnerFuer({ art: 'quatsch' }).ordner, 'Sonstiges'); assert.equal(P.ordnerFuer({ art: 'betrug' }).ordner, 'Verdächtig'); assert.equal(P.ordnerFuer({ art: 'rechnung', verdacht: 'x' }).ordner, 'Verdächtig');
});

test('Anhänge mit dem Namen „posten.json“ oder dem des Originals überschreiben nichts', () => {
  const a = ablageNeu('Rechnungen'); writeFileSync(join(a, P.KORB, 'Mail.eml'), 'x');
  const r = P.postenAblegen({ ordner: P.KORB, id: 'Mail.eml', nach: 'Rechnungen', felder: { titel: 'Mail mit Anhängen', quelle: 'mail', eingang: '2026-11-13T10:00' },
    anhaenge: [{ name: 'posten.json', daten: Buffer.from('böse') }, { name: 'Mail.eml', daten: Buffer.from('zweite') }, { name: 'ordner.json', daten: Buffer.from('böse') }, { name: 'POSTEN.JSON', daten: Buffer.from('böse2') }] });
  const j = lesenJson(join(a, r.ordner, r.id, 'posten.json')); assert.equal(j.titel, 'Mail mit Anhängen'); assert.ok(!j.anhaenge.includes('posten.json'), `Anhänge: ${j.anhaenge}`);
  assert.equal(readFileSync(join(a, r.ordner, r.id, 'Mail.eml'), 'utf8'), 'x', 'das Original bleibt'); assert.ok(P.postenEinzeln(r.ordner, r.id), 'Posten bleibt lesbar');
  for (const n of j.anhaenge) assert.ok(existsSync(join(a, r.ordner, r.id, n)), n);
});

test('Eingang aus dem Namen: Scanner- und Handy-Namen, ungültige Tage, 29. Februar', () => {
  const t = (n) => P.zeitAusName(n, null);
  assert.equal(t('Scan 2026-11-12 0832.pdf'), '2026-11-12T08:32'); assert.equal(t('IMG_20261112_083200.jpg'), '2026-11-12T08:32'); assert.equal(t('Foto 2026.11.12 17-45.png'), '2026-11-12T17:45');
  assert.equal(t('Scan 2028-02-29 10-00.pdf'), '2028-02-29T10:00', 'Schaltjahr'); assert.equal(t('Scan 2027-02-29 10-00.pdf'), null, '2027 hat keinen 29. Februar');
  assert.equal(t('Scan 2026-13-01.pdf'), null); assert.equal(t('Scan 2026-11-31.pdf'), null); assert.equal(t('Scan 2026-11-12 2561.pdf'), '2026-11-12T00:00', 'Uhrzeit unmöglich: nur der Tag');
  assert.equal(t('Rechnung Nr 2024001234.pdf'), null, 'Rechnungsnummer ist kein Datum'); assert.equal(t(''), null); assert.equal(t(undefined), null);
  assert.equal(t('Scan 2026-12-31 2359.pdf'), '2026-12-31T23:59'); assert.equal(t('Scan 2026-01-01 0000.pdf'), '2026-01-01T00:00');
});

test('Datumsformate im Code: 13.11.2026, 2026-11-13, mit Monatsnamen; unmögliche Tage gelten nicht', () => {
  const h = '2026-11-13';
  assert.equal(S.datumLesen('13.11.2026'), '2026-11-13'); assert.equal(S.datumLesen('2026-11-13'), '2026-11-13'); assert.equal(S.datumLesen('13. 11. 2026'), '2026-11-13'); assert.equal(S.datumLesen('3.1.2027'), '2027-01-03');
  assert.equal(S.datumLesen('2026-11-13T10:00:00'), '2026-11-13'); assert.equal(S.datumLesen('29.02.2028'), '2028-02-29'); assert.equal(S.datumLesen('29.02.2027'), null); assert.equal(S.datumLesen('2026-02-30'), null);
  assert.equal(S.datumLesen('31.04.2026'), null); assert.equal(S.datumLesen('32.01.2026'), null); assert.equal(S.datumLesen('0.1.2026'), null); assert.equal(S.datumLesen(''), null); assert.equal(S.datumLesen(null), null);
  const im = (t) => [...S.datenImText(t, h)].sort();
  assert.deepEqual(im('Zahlbar bis 13.11.2026'), ['2026-11-13']); assert.deepEqual(im('Zahlbar bis 13. November 2026'), ['2026-11-13']); assert.deepEqual(im('fällig am 2026-11-13'), ['2026-11-13']);
  assert.deepEqual(im('am 1. März 2027'), ['2027-03-01']); assert.deepEqual(im('13.11.26'), ['2026-11-13']); assert.deepEqual(im('29.2.2028 und 29.02.2027'), ['2028-02-29']); assert.deepEqual(im('Nov 13, 2026'), ['2026-11-13']);
  assert.deepEqual(im('31. Dezember 2026'), ['2026-12-31']); assert.deepEqual(im('31. Februar 2026'), [], 'es gibt keinen 31. Februar'); assert.deepEqual(im('am 29.02.'), ['2028-02-29'].filter(() => false), 'ohne Jahr: dieses und nächstes Jahr, beide ohne 29. Februar');
  const zr = (a) => S.datumRechnen(a, h);
  assert.equal(zr({ ausgang: '2026-01-31', monate: 1 }).datum, '2026-02-28', 'Monatsende'); assert.equal(zr({ ausgang: '2028-01-31', monate: 1 }).datum, '2028-02-29', 'Schaltjahr'); assert.equal(zr({ ausgang: '2026-12-31', tage: 1 }).datum, '2027-01-01', 'Jahresende');
  assert.equal(zr({ ausgang: '2026-11-30', tage: 1 }).datum, '2026-12-01'); assert.equal(zr({ ausgang: '2028-02-28', tage: 1 }).datum, '2028-02-29'); assert.equal(zr({ ausgang: '2027-02-28', tage: 1 }).datum, '2027-03-01');
  assert.equal(zr({ ausgang: '2026-11-13', wochentag: 'freitag' }).datum, '2026-11-20', 'nächster Freitag nach einem Freitag: eine Woche später'); assert.equal(zr({ ausgang: '2026-11-13', wochen: 2 }).datum, '2026-11-27');
  assert.equal(zr({ ausgang: '2026-11-13', monate: -12 }).datum, '2025-11-13'); assert.equal(zr({ ausgang: '2026-03-31', monate: -1 }).datum, '2026-02-28'); assert.match(zr({ ausgang: 'morgen' }).fehler, /JJJJ-MM-TT/); assert.match(zr({ tage: 1.5 }).fehler, /ganze Zahlen/);
});

test('Beträge im Code: deutsche und englische Schreibweise, Rundung auf Cent', () => {
  assert.equal(S.betragLesen('87,40'), 87.4); assert.equal(S.betragLesen('€ 87.40'), 87.4); assert.equal(S.betragLesen('1.245,15'), 1245.15); assert.equal(S.betragLesen('1,245.15'), 1245.15); assert.equal(S.betragLesen(0.1 + 0.2), 0.3);
  assert.equal(S.betragLesen('12,345678'), 12.35, 'Cent werden gerundet'); assert.equal(S.betragLesen(Infinity), null); assert.equal(S.betragLesen('abc'), null); assert.equal(S.betragLesen(''), null);
  assert.equal(S.betragBelegt(0.3, 'Posten 0,10 und 0,20').ok, true, 'Summe aus zwei Beträgen im Text'); assert.equal(S.betragBelegt(0.31, 'Posten 0,10 und 0,20').ok, false);
});

function rechnungenAnlegen(a, liste) {
  liste.forEach((r, i) => postenAnlegen(a, r.ordner ?? 'Rechnungen', `p${i + 1} ${(r.name ?? 'Rechnung').replace(/[\\/:"*?<>|\u0000-\u001f]/g, '-')}`, { titel: r.name ?? 'Rechnung', absender: r.von ?? `Firma ${i + 1}`, eingang: r.eingang ?? '2026-11-01T10:00', stand: r.stand ?? 'neu', verdacht: r.verdacht ?? null,
    doppelt: r.doppelt ?? null, sha256: r.sha, betraege: r.betraege, fristen: r.fristen ?? [], termine: r.termine ?? [] }));
}
const R = (betrag, faellig, extra = {}) => ({ art: 'rechnung', betrag, faellig, waehrung: 'EUR', ...extra });

test('Tabelle Rechnungen: mehrere Währungen, Gutschrift, bezahlt, Verdacht, Doppeltes; Summen in Cent (0,1 + 0,2 = 0,3)', () => {
  const a = ablageNeu('Rechnungen'); heute('2026-11-13');
  rechnungenAnlegen(a, [{ betraege: [R(0.1, '2026-11-20')] }, { betraege: [R(0.2, '2026-11-13')] }, { betraege: [R(100, '2026-11-14', { waehrung: 'CHF' })] }, { betraege: [R(50, '2026-11-01')] },
    { betraege: [{ art: 'gutschrift', betrag: 20, waehrung: 'EUR' }] }, { stand: 'erledigt', betraege: [R(10.1, '2026-10-15')] }, { verdacht: 'Fälschung', betraege: [R(999, '2026-11-15')] },
    { doppelt: { ordner: 'Rechnungen', id: 'p1 Rechnung' }, betraege: [R(0.1, '2026-11-20')] }, { betraege: [R(1e9 / 7, '2026-12-01')] }]);
  const t = T.tabelle('rechnungen'), s = Object.fromEntries(t.summen.map((x) => [x.name, x]));
  const rest = Math.round(1e9 / 7 * 100) / 100;
  assert.equal(s['Offen'].wert, Math.round((0.1 + 0.2 + 50 + rest) * 100) / 100); assert.equal(s['Offen'].zahl, 4);
  assert.equal(s['Überfällig'].wert, 50); assert.equal(s['Überfällig'].zahl, 1); assert.equal(s['Überfällig'].ton, 'r');
  assert.equal(s['Fällig in 7 Tagen'].wert, 0.3, '0,1 + 0,2 ist genau 0,30'); assert.equal(s['Fällig in 7 Tagen'].zahl, 2);
  assert.equal(s['Bezahlt 2026'].wert, 10.1); assert.equal(t.fremd, 1, 'der Franken steht nicht in den Euro-Summen'); assert.equal(t.zeilen.length, 7, 'Verdacht bleibt sichtbar, Doppeltes und Gutschrift fehlen');
  assert.ok(t.zeilen.some((z) => z.verdacht && z.stand === 'Verdacht'));
  assert.ok(!t.zeilen.some((z) => z.betrag === 20), 'eine Gutschrift ist keine Rechnung');
  const b = ablageNeu('Rechnungen'); rechnungenAnlegen(b, Array.from({ length: 10 }, () => ({ betraege: [R(0.1, '2026-11-30')] })));
  assert.equal(T.tabelle('rechnungen').summen[0].wert, 1, 'zehnmal 0,10 sind 1,00'); assert.equal(Object.is(T.tabelle('rechnungen').summen[0].wert, 1), true);
  const c = ablageNeu('Rechnungen'); rechnungenAnlegen(c, [33.33, 33.33, 33.34, 1.15, 2.3, 4.35].map((x) => ({ betraege: [R(x, '2026-11-30')] }))); assert.equal(T.tabelle('rechnungen').summen[0].wert, 107.8);
});

test('Tabelle Rechnungen: Fristen über Monatsende, Jahresende und 29. Februar; unmögliche Tage', () => {
  const a = ablageNeu('Rechnungen'); const tage = (hh, faellig) => { heute(hh); return T.tabelle('rechnungen').zeilen.find((z) => z.faellig === faellig)?.tage; };
  rechnungenAnlegen(a, ['2026-12-01', '2026-11-30', '2027-01-01', '2027-01-07', '2027-01-08', '2028-02-29', '2028-03-01', '2027-03-01'].map((f) => ({ betraege: [R(10, f)] })));
  assert.equal(tage('2026-11-30', '2026-12-01'), 1, 'Monatsende'); assert.equal(tage('2026-11-30', '2026-11-30'), 0); assert.equal(tage('2026-12-31', '2027-01-01'), 1, 'Jahresende');
  assert.equal(tage('2026-12-31', '2027-01-07'), 7); assert.equal(tage('2026-12-31', '2027-01-08'), 8); heute('2026-12-31'); assert.equal(T.tabelle('rechnungen').summen[2].zahl, 2, 'bis 7 Tage: 01.01. und 07.01., nicht 08.01., nicht die vergangenen');
  assert.equal(tage('2028-02-28', '2028-02-29'), 1, 'Schaltjahr'); assert.equal(tage('2028-02-28', '2028-03-01'), 2); assert.equal(tage('2027-02-28', '2027-03-01'), 1, '2027 hat keinen 29. Februar');
  assert.equal(tage('2026-11-14', '2026-12-01'), 17); assert.equal(tage('2028-03-01', '2028-02-29'), -1, 'überfällig seit gestern');
  heute('2028-03-01'); assert.equal(T.tabelle('rechnungen').zeilen.find((z) => z.faellig === '2028-02-29').stand, 'überfällig');
  const b = ablageNeu('Rechnungen'); rechnungenAnlegen(b, [{ betraege: [R(10, '2027-02-29'), R(20, '2026-04-31'), R(30, '29.02.2028'), R(40, '')] }]);
  const z = T.tabelle('rechnungen').zeilen; assert.equal(z.length, 4); assert.ok(z.every((x) => x.faellig === null && x.tage === null && x.stand === 'offen'));
});

test('Tabelle Belege: Gutschriften getrennt, Franken fremd, Vorjahr zählt nicht, bezahlte Rechnungen gehören zu den Ausgaben', () => {
  const a = ablageNeu('Rechnungen', 'Bestellungen'); heute('2026-11-13');
  rechnungenAnlegen(a, [{ betraege: [{ art: 'gutschrift', betrag: 20, waehrung: 'EUR', datum: '2026-11-02' }] }, { betraege: [{ art: 'bezahlt', betrag: 23.47, waehrung: 'EUR', datum: '2026-11-11' }] },
    { betraege: [{ art: 'abbuchung', betrag: 0.1, waehrung: 'EUR', datum: '2026-03-05' }, { art: 'abbuchung', betrag: 0.2, waehrung: 'EUR', datum: '2026-03-06' }, { art: 'abbuchung', betrag: 5, waehrung: 'CHF', datum: '2026-03-07' }] },
    { betraege: [{ art: 'abbuchung', betrag: 99, waehrung: 'EUR', datum: '2025-12-31' }] }, { stand: 'erledigt', betraege: [R(10.1, '2026-10-15')] }, { verdacht: 'Fälschung', betraege: [{ art: 'bezahlt', betrag: 500, waehrung: 'EUR', datum: '2026-11-01' }] },
    { doppelt: { ordner: 'Rechnungen', id: 'x' }, betraege: [{ art: 'bezahlt', betrag: 23.47, waehrung: 'EUR', datum: '2026-11-11' }] }]);
  const t = T.tabelle('belege'), s = Object.fromEntries(t.summen.map((x) => [x.name, x]));
  assert.equal(s['Ausgaben 2026'].wert, 33.87, '23,47 + 0,10 + 0,20 + 10,10'); assert.equal(s['Ausgaben 2026'].zahl, 4); assert.equal(s['Davon diesen Monat'].wert, 23.47); assert.equal(s['Gutschriften 2026'].wert, 20); assert.equal(s['Gutschriften 2026'].zahl, 1);
  assert.equal(t.fremd, 1); assert.ok(t.zeilen.some((z) => z.betrag === 99), 'das Vorjahr steht in der Liste'); assert.ok(t.zeilen.some((z) => z.art === 'Rechnung bezahlt' && z.betrag === 10.1));
  assert.equal(t.zeilen.filter((z) => z.betrag === 23.47).length, 1, 'Doppeltes steht nicht doppelt'); assert.ok(t.zeilen.some((z) => z.verdacht && z.betrag === 500), 'Verdacht bleibt sichtbar');
});

test('Tabelle Abos: Jahressumme stimmt auch bei Beträgen, die sich nicht glatt durch 12 teilen', () => {
  const a = ablageNeu('Verträge'); heute('2026-11-13');
  const abo = (von, betrag, rhythmus, extra = {}) => ({ von, ordner: 'Verträge', betraege: [{ art: 'laufend', betrag, rhythmus, waehrung: extra.waehrung ?? 'EUR' }], ...extra });
  rechnungenAnlegen(a, [abo('Versicherung Muster', 100, 'jaehrlich'), abo('Funkwelt Mobil', 19.9, 'monatlich'), abo('Zeitung', 30, 'vierteljaehrlich'), abo('Hosting', 59.99, 'halbjaehrlich'),
    abo('Schweizer Dienst', 50, 'monatlich', { waehrung: 'CHF' }), abo('Betrug AG', 77, 'monatlich', { verdacht: 'Fälschung' })]);
  const t = T.tabelle('abos'), s = Object.fromEntries(t.summen.map((x) => [x.name, x])), z = (n) => t.zeilen.find((x) => x.aussteller === n);
  assert.equal(z('Versicherung Muster').proMonat, 8.33); assert.equal(z('Zeitung').proMonat, 10); assert.equal(z('Hosting').proMonat, 10);
  assert.equal(s['Je Jahr'].wert, 578.78, '100 + 19,90 · 12 + 30 · 4 + 59,99 · 2 = 100 + 238,80 + 120 + 119,98'); assert.equal(s['Je Monat'].zahl, 4); assert.equal(t.fremd, 1, 'CHF zählt nicht mit');
  const monat = s['Je Monat'].wert; assert.ok(Math.abs(monat * 12 - s['Je Jahr'].wert) < 0.5, `Monat ${monat} · 12 liegt höchstens ein paar Cent neben dem Jahr`);
});

test('Tabelle Fristen: kommende zuerst, Vorbeigegangenes hinten, Termine mit Uhrzeit, Erledigtes zählt nicht als kommend', () => {
  const a = ablageNeu('Behörden'); heute('2026-11-13');
  rechnungenAnlegen(a, [{ ordner: 'Behörden', betraege: [], fristen: [{ was: 'Einspruch', datum: '2026-11-20' }, { was: 'Alt', datum: '2026-11-01' }, { was: 'Gleich', datum: '2026-11-13' }, { was: 'Ungültig', datum: '2027-02-29' }], termine: [{ was: 'Amt', datum: '2026-11-13', uhr: '9:05', ort: 'Rathaus' }] },
    { ordner: 'Behörden', stand: 'erledigt', betraege: [], fristen: [{ was: 'Erledigt', datum: '2026-11-15' }] }, { ordner: 'Behörden', verdacht: 'x', betraege: [], fristen: [{ was: 'Falsch', datum: '2026-11-14' }] }]);
  const t = T.tabelle('fristen'); assert.deepEqual(t.zeilen.map((z) => z.was), ['Gleich', 'Amt (Rathaus)', 'Falsch', 'Erledigt', 'Einspruch', 'Alt'], 'am selben Tag zuerst ohne Uhrzeit, dann nach Uhrzeit');
  assert.deepEqual(t.zeilen.map((z) => [z.was, z.stand]).filter(([w]) => ['Einspruch', 'Erledigt', 'Falsch'].includes(w)), [['Falsch', 'Verdacht'], ['Erledigt', 'erledigt'], ['Einspruch', 'offen']]);
  assert.equal(t.zeilen.at(-1).was, 'Alt', 'Vorbeigegangenes steht hinten'); assert.ok(!t.zeilen.some((z) => z.was === 'Ungültig'), 'ein unmöglicher Tag wird nicht eingetragen');
  assert.equal(t.zeilen[1].uhr, '09:05', 'Uhrzeit mit führender Null'); assert.equal(t.summen.find((s) => s.name === 'Nächste 7 Tage').zahl, 3, 'Gleich und Amt heute, Einspruch in 7 Tagen; nicht Verdacht, nicht Erledigtes');
  assert.equal(t.summen.find((s) => s.name === 'Vorbei').zahl, 1);
});

function zipLesen(buf) {
  const ende = buf.length - 22, anzahl = buf.readUInt16LE(ende + 10); let p = buf.readUInt32LE(ende + 16); const aus = new Map();
  for (let i = 0; i < anzahl; i++) {
    const methode = buf.readUInt16LE(p + 10), gepackt = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), kl = buf.readUInt16LE(p + 32), lokal = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString('utf8'), lnl = buf.readUInt16LE(lokal + 26), lel = buf.readUInt16LE(lokal + 28), daten = buf.subarray(lokal + 30 + lnl + lel, lokal + 30 + lnl + lel + gepackt);
    aus.set(name, (methode === 8 ? inflateRawSync(daten) : daten).toString('utf8')); p += 46 + nl + el + kl;
  }
  return aus;
}
test('Excel und CSV aus den Tabellen: Umlaute bleiben, = + - @ am Anfang werden nie zur Formel, Trennzeichen und Anführungszeichen werden gequotet', async () => {
  const a = ablageNeu('Rechnungen'); heute('2026-11-13');
  const bose = ['=HYPERLINK("http://boese.example","Klick")', '+49 Müller; "Söhne"', '-2+3', '@SUM(1+1)', '\t=1+1', '\r=1+1', '\u0001=1+1', 'Zeile 1\nZeile 2', 'Größe; Ärger, Öl'];
  rechnungenAnlegen(a, bose.map((t, i) => ({ name: t, von: bose[(i + 1) % bose.length], betraege: [R(12.5 + i, '2026-11-20', { zweck: bose[(i + 2) % bose.length] }), { art: 'laufend', betrag: 9.99, rhythmus: 'monatlich', waehrung: 'EUR' }, { art: 'bezahlt', betrag: 3.5, datum: '2026-11-02', waehrung: 'EUR' }], fristen: [{ was: t, datum: '2026-11-25', grundlage: 'Kündigung' }] })));
  for (const art of Object.keys(T.TABELLEN)) {
    const c = await T.csvDaten(art); assert.ok(c.startsWith('﻿'), 'BOM für Excel');
    const zeilen = []; { let f = '', zeile = [], quote = false; for (let i = 1; i < c.length; i++) { const ch = c[i]; if (quote) { if (ch === '"' && c[i + 1] === '"') { f += '"'; i++; } else if (ch === '"') quote = false; else f += ch; } else if (ch === '"') quote = true; else if (ch === ';') { zeile.push(f); f = ''; } else if (ch === '\r' && c[i + 1] === '\n') { zeile.push(f); zeilen.push(zeile); zeile = []; f = ''; i++; } else f += ch; } }
    const breite = zeilen[0].length; assert.ok(zeilen.length > 1, art); assert.ok(zeilen.every((z) => z.length === breite), `${art}: jede Zeile hat ${breite} Spalten, auch bei Semikolon, Anführungszeichen und Zeilenumbruch im Text`);
    for (const z of zeilen) for (const f of z) assert.ok(!/^[=+\-@\t\r]/.test(f) || /^[+-]?\d+(,\d+)?$/.test(f), `${art}: Feld „${f.slice(0, 40)}“ könnte Excel als Formel lesen`);
  }
  const rc = await T.csvDaten('rechnungen'); assert.ok(rc.includes('\'=HYPERLINK'), 'Formel entschärft'); assert.ok(rc.includes('Größe; Ärger, Öl'.replace(/^/, '"').replace(/$/, '"')), 'Umlaute bleiben, Semikolon gequotet');
  const x = zipLesen(await T.xlsxDaten()), blaetter = [...x.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)); assert.equal(blaetter.length, 5, 'Übersicht + 4 Tabellen');
  const formeln = blaetter.map((n) => ({ n, f: (x.get(n).match(/<f>/g) ?? []).length })); assert.equal(formeln.filter((b) => b.f).length, 1, `Formeln nur in einem Blatt (die Summe der Abos): ${JSON.stringify(formeln)}`);
  const ss = x.get('xl/sharedStrings.xml'); assert.ok(ss.includes('=HYPERLINK(&quot;http://boese.example&quot;'), 'der Text bleibt Text'); assert.ok(ss.includes('Größe; Ärger, Öl')); assert.ok(!/<c [^>]*><f>[^<]*HYPERLINK/.test(x.get(blaetter[1])));
  assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test([...x.values()].join('')), 'keine Steuerzeichen im XML');
  const ziel = await T.tabellenDateiSchreiben(); assert.equal(basename(ziel), 'Tabellen.xlsx'); assert.ok(!readdirSync(a).some((n) => /\.neu$/.test(n)), 'keine Zwischendatei');
  assert.equal(P.allesLesen().ordner.some((o) => /Tabellen/.test(o.name)), false);
});

test('Schnittstelle: zu große Datei (über 60 MB) wird abgewiesen und nicht abgelegt; unbekannte Tabellen geben 404', async () => {
  const a = ablageNeu('Privat');
  const res = () => ({ code: null, body: '', heads: {}, writeHead(c, h) { this.code = c; this.heads = h ?? {}; }, end(b) { this.body = Buffer.isBuffer(b) ? b : String(b ?? ''); } });
  const gross = Object.assign(Readable.from((function* () { for (let i = 0; i < 62; i++) yield Buffer.alloc(1024 * 1024, 65); })()), { method: 'POST', headers: {} }), r1 = res();
  await P.postApi(gross, r1, new URL('http://x/api/app/post/hinzufuegen?ordner=Privat&name=Riesig.txt'), { eigeneSeite: () => true, vonHier: () => true });
  assert.equal(r1.code, 413); assert.deepEqual(readdirSync(join(a, 'Privat')), [], 'nichts abgelegt');
  const klein = Object.assign(Readable.from([Buffer.from('ok')]), { method: 'POST', headers: {} }), r2 = res();
  await P.postApi(klein, r2, new URL('http://x/api/app/post/hinzufuegen?ordner=Privat&name=Klein.txt'), { eigeneSeite: () => true, vonHier: () => true }); assert.equal(r2.code, 200);
  const fremd = Object.assign(Readable.from([Buffer.from('x')]), { method: 'POST', headers: {} }), r3 = res();
  await P.postApi(fremd, r3, new URL('http://x/api/app/post/hinzufuegen?ordner=Privat&name=Fremd.txt'), { eigeneSeite: () => true, vonHier: () => false }); assert.equal(r3.code, 403); assert.deepEqual(readdirSync(join(a, 'Privat')), ['Klein.txt']);
  for (const [pfad, code] of [['/api/app/tabellen?art=quatsch', 404], ['/api/app/tabellen?art=../../etc/passwd', 404], ['/api/app/tabellen/csv?art=quatsch', 404], ['/api/app/tabellen/csv?art=..', 404], ['/api/app/tabellen/unbekannt', 404], ['/api/app/tabellen/csv?art=rechnungen', 200], ['/api/app/tabellen/xlsx', 200]]) {
    const r = res(); await T.tabellenApi({ method: 'GET', headers: {} }, r, new URL(`http://x${pfad}`), { eigeneSeite: () => true }); assert.equal(r.code, code, pfad);
  }
  const r4 = res(); await T.tabellenApi(Object.assign(Readable.from([Buffer.from('{}')]), { method: 'POST', headers: {} }), r4, new URL('http://x/api/app/tabellen/oeffnen'), { eigeneSeite: () => false }); assert.equal(r4.code, 403);
});

test('IMAP: Sperre gegen Schreib- und Sendebefehle in jeder Schreibweise; Quellcode kennt kein Senden', () => {
  for (const z of ['store 1 +flags (\\seen)', 'UID  STORE 1 +FLAGS (\\Seen)', 'UID\tSTORE 1 +FLAGS (\\Seen)', ' STORE 1', 'uid store 1', 'uid move 1 "x"', 'uid copy 1 "x"', 'Uid Expunge', 'expunge', 'delete "INBOX"', 'append "INBOX" {1}', 'select "INBOX"',
    'UID FETCH 1 (RFC822.TEXT)', 'UID FETCH 1 (BODY[TEXT])', 'UID FETCH 1 (BODY.PEEK[] BODY[])', 'UID FETCH 1 (FLAGS) STORE', 'UID FETCH 1 (UID)\u0000', 'UID SEARCH ALL; STORE', 'XLIST "" "*"', 'AUTHENTICATE PLAIN', 'ENABLE UTF8=ACCEPT', 'SETFLAGS', 'LOGOUT now', 'NOOP 1', 'SMTP', 'MAIL FROM:<a@b.example>', 'SEND', 'DATA'])
    assert.throws(() => befehlPruefen(z), /Gesperrt/, JSON.stringify(z));
  for (const z of ['UID FETCH 1:* (UID RFC822.SIZE INTERNALDATE)', 'uid fetch 7 (body.peek[])', 'UID FETCH 1,2 (UID BODY.PEEK[HEADER])', 'UID SEARCH UID 8:*', 'EXAMINE "Rechnungen/Größe"', 'LIST "" "*"']) assert.doesNotThrow(() => befehlPruefen(z), z);
  for (const f of ['imap.mjs', 'quellen.mjs']) { const q = readFileSync(join(wurzel, 'werkzeuge', f), 'utf8'); assert.ok(!/nodemailer|sendmail|smtp|createTransport|\bnet\.connect\([^)]*(25|465|587)\b/i.test(q.replace(/\/\/.*$/gm, '')), `${f}: kein Senden`); }
});

test('IMAP: bricht der Server die Verbindung mitten im Abholen ab, kommt ein Fehler (kein Hängen), und es wurde nie etwas Schreibendes geschickt', { timeout: 20000 }, async () => {
  for (const stufe of ['nach-login', 'nach-examine', 'mitten-im-fetch']) {
    const mitschrift = [], sockets = new Set(); let angenommen = 0;
    const srv = net.createServer((s) => {
      sockets.add(s); angenommen++; s.on('error', () => {}); s.on('close', () => sockets.delete(s)); let puf = '';
      s.write('* OK [CAPABILITY IMAP4rev1] Ersatz\r\n');
      s.on('data', (d) => {
        puf += d.toString('latin1'); let i; while ((i = puf.indexOf('\r\n')) >= 0) {
          const zeile = puf.slice(0, i); puf = puf.slice(i + 2); const [tag, ...rest] = zeile.split(' '), text = rest.join(' '), verb = rest[0]?.toUpperCase(); mitschrift.push(text);
          if (verb === 'CAPABILITY') s.write(`* CAPABILITY IMAP4rev1\r\n${tag} OK\r\n`);
          else if (verb === 'LOGIN') { if (stufe === 'nach-login') return s.destroy(); s.write(`${tag} OK angemeldet\r\n`); }
          else if (verb === 'LIST') s.write(`* LIST (\\HasNoChildren) "/" "INBOX"\r\n${tag} OK\r\n`);
          else if (verb === 'EXAMINE') { if (stufe === 'nach-examine') return s.destroy(); s.write(`* 3 EXISTS\r\n* OK [UIDVALIDITY 1] x\r\n* OK [UIDNEXT 4] x\r\n${tag} OK [READ-ONLY] fertig\r\n`); }
          else if (verb === 'UID' && /SEARCH/i.test(text)) s.write(`* SEARCH 1 2 3\r\n${tag} OK\r\n`);
          else if (verb === 'UID' && /FETCH/i.test(text)) { s.write('* 1 FETCH (UID 1 RFC822.SIZE 500 BODY[] {500}\r\nFrom: a@example.test\r\nSub'); return setTimeout(() => s.destroy(), 20); }
          else if (verb === 'LOGOUT') s.end(`* BYE\r\n${tag} OK\r\n`);
          else s.write(`${tag} BAD unbekannt\r\n`);
        }
      });
    });
    const port = await freierPort(); await new Promise((r) => srv.listen(port, '127.0.0.1', r));
    try {
      const t0 = Date.now();
      const r = await mailsHolen({ host: '127.0.0.1', port, tls: false, benutzer: 'mustermann@example.test', passwort: 'geheim-123' }, { ordner: ['INBOX'] }).then((x) => ({ ok: x }), (e) => ({ fehler: e }));
      assert.ok(Date.now() - t0 < 15000, `${stufe}: dauerte zu lang`);
      assert.ok(r.fehler || (r.ok.mails.length === 0), `${stufe}: ein abgebrochenes Abholen liefert keine halbe Mail: ${JSON.stringify(r.ok?.mails?.map((m) => m.uid))}`);
      if (r.fehler) assert.ok(!String(r.fehler.message).includes('geheim-123'), 'kein Passwort in der Meldung');
      assert.ok(mitschrift.every((z) => /^(CAPABILITY|LOGIN|LIST|EXAMINE|UID SEARCH|UID FETCH|NOOP|LOGOUT)\b/.test(z)), `${stufe}: ${mitschrift.join(' | ')}`);
    } finally { for (const s of sockets) s.destroy(); await new Promise((r) => srv.close(r)); }
  }
});

const mailMit = (teile, kopf = '') => `From: "Müller & Söhne" <info@mueller.example>\r\nSubject: Rechnung =?UTF-8?Q?M=C3=A4rz?=\r\nDate: Thu, 12 Nov 2026 09:30:00 +0100\r\n${kopf}MIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="GRENZE"\r\n\r\n${teile.join('')}--GRENZE--\r\n`;
const teil = (typ, kopf, inhalt) => `--GRENZE\r\nContent-Type: ${typ}\r\n${kopf}\r\n${inhalt}\r\n`;
test('Mail mit Anhängen: Pfade im Namen, Programme und Umlaute; nur sichere Anhänge kommen in die Ablage', async () => {
  const a = ablageNeu('Rechnungen'), b64 = (x) => Buffer.from(x).toString('base64');
  const roh = mailMit([teil('text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit\r\n', 'Rechnung 12,50 EUR bis 20.11.2026, ABSENDER=Mueller TITEL=Maerz'),
    teil('application/pdf; name="../../evil.pdf"', `Content-Disposition: attachment; filename="../../evil.pdf"\r\nContent-Transfer-Encoding: base64\r\n`, b64('kein echtes PDF')),
    teil('application/octet-stream', `Content-Disposition: attachment; filename="Rechnung.pdf.exe"\r\nContent-Transfer-Encoding: base64\r\n`, b64('MZ programm')),
    teil('application/pdf', `Content-Disposition: attachment; filename*=UTF-8''M%C3%BCller%20Rechnung%20%E2%80%9EM%C3%A4rz%E2%80%9C.pdf\r\nContent-Transfer-Encoding: base64\r\n`, b64('%PDF-1.4 nichts')),
    teil('application/octet-stream', `Content-Disposition: attachment; filename="Makro.DOCM"\r\nContent-Transfer-Encoding: base64\r\n`, b64('makro')),
    teil('text/plain', `Content-Disposition: attachment; filename=""\r\n`, 'ohne Namen'), teil('text/plain', `Content-Disposition: attachment; filename="../.hidden:name?.txt"\r\n`, 'versteckt')]);
  const pfad = join(a, P.KORB, 'Mail.eml'); writeFileSync(pfad, roh); const x = await L.lesen(pfad);
  assert.deepEqual(x.anhaenge.map((n) => n.name), ['evil.pdf', 'Rechnung.pdf.exe', 'Müller Rechnung „März“.pdf', 'Makro.DOCM', 'Anhang 5', 'hidden-name?.txt'], 'Namen ohne Pfad, ohne Verstecktes');
  assert.deepEqual(x.anhaenge.map((n) => n.gefaehrlich), [false, true, false, true, false, false]); assert.equal(x.verdaechtig.length, 2); assert.match(x.text, /Rechnung.pdf.exe – ein Programm, nicht geöffnet/);
  assert.equal(x.mail.betreff, 'Rechnung März'); assert.equal(x.mail.vonAdresse, 'info@mueller.example'); assert.equal(x.mail.vonName, 'Müller & Söhne');
  postenGesehen = []; const r = await G.probeLesen({ ordner: P.KORB, id: 'Mail.eml', pfad, mtimeMs: 0 }), ordner = join(a, r.ordner), posten = readdirSync(ordner).find((n) => statSync(join(ordner, n)).isDirectory());
  const saved = readdirSync(join(ordner, posten)).sort(); assert.ok(!saved.some((n) => /exe|docm/i.test(n)), `Programme werden nicht gespeichert: ${saved}`); assert.ok(saved.includes('evil.pdf') && saved.includes('Müller Rechnung „März“.pdf'));
  assert.ok(alleDateien(a).every((p) => p.startsWith(a)), 'nichts außerhalb'); assert.ok(!existsSync(join(a, '..', 'evil.pdf')) && !existsSync(join(tmp, 'evil.pdf')));
  assert.match(lesenJson(join(ordner, posten, 'posten.json')).verdacht, /Programm oder Skript/, 'das Programm im Anhang macht die Post verdächtig, egal was das Modell meint');
  assert.equal(r.ordner, 'Verdächtig');
});

test('Mail mit kaputten Daten und Verschachtelung: kein Absturz, begrenzte Arbeit', () => {
  for (const d of ['Thu, 30 Feb 2026 10:00:00 +0100', 'Mon, 99 Foo 2026', 'garbage', '', '0', 'Thu, 01 Jan 1900 00:00:00 +0000', 'Sat, 01 Jan 9999 00:00:00 +0000']) {
    const m = P.mailLesen(Buffer.from(`From: a@example.test\r\nDate: ${d}\r\nSubject: x\r\n\r\ntext`)); assert.ok(m.datum === null || /^\d{4,}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(m.datum), `${d} → ${m.datum}`);
  }
  assert.equal(P.mailLesen(Buffer.alloc(0)).text, ''); assert.equal(P.mailLesen(Buffer.from('nur eine Zeile ohne Kopf')).betreff, null);
  const t0 = Date.now(); let tief = 'Inhalt ganz unten'; for (let i = 0; i < 50; i++) tief = `Content-Type: multipart/mixed; boundary="B${i}"\r\n\r\n--B${i}\r\n${tief}\r\n--B${i}--\r\n`;
  const viele = `Content-Type: multipart/mixed; boundary="X"\r\n\r\n${Array.from({ length: 5000 }, (_, i) => `--X\r\nContent-Type: text/plain\r\n\r\nTeil ${i}\r\n`).join('')}--X--\r\n`;
  for (const roh of [tief, viele, `Content-Type: multipart/mixed\r\n\r\nohne Grenze`, `Content-Type: multipart/mixed; boundary="Y"\r\n\r\n--Y\r\nohne Ende`]) assert.doesNotThrow(() => P.mailLesen(Buffer.from(roh)));
  assert.ok(Date.now() - t0 < 5000, `dauerte ${Date.now() - t0} ms`);
});

test('Abos: zwei Verträge desselben Anbieters zählen beide (Strom und Gas bei den Stadtwerken)', () => {
  const a = ablageNeu('Verträge'); heute('2026-11-13');
  rechnungenAnlegen(a, [{ von: 'Stadtwerke Talheim', name: 'Strom Abschlag', ordner: 'Verträge', betraege: [{ art: 'laufend', betrag: 50, rhythmus: 'monatlich' }] }, { von: 'Stadtwerke Talheim', name: 'Gas Abschlag', ordner: 'Verträge', betraege: [{ art: 'laufend', betrag: 30, rhythmus: 'monatlich' }] }]);
  assert.equal(T.tabelle('abos').summen[0].wert, 80);
});
test('Abos: eine Preiserhöhung ersetzt nur den Preis desselben Vertrags (Vertragsnummer oder gleiches Worum)', () => {
  const a = ablageNeu('Verträge'); heute('2026-11-13');
  const m = (betrag, zweck) => [{ art: 'laufend', betrag, rhythmus: 'monatlich', zweck }];
  rechnungenAnlegen(a, [
    { von: 'Stadtwerke Talheim', name: 'Strom Abschlag', ordner: 'Verträge', eingang: '2026-01-05T10:00', betraege: m(50, 'Vertragsnummer 4711-A') },
    { von: 'Stadtwerke Talheim', name: 'Gas Abschlag', ordner: 'Verträge', eingang: '2026-01-06T10:00', betraege: m(30, 'Vertragsnummer 4712-B') },
    { von: 'Stadtwerke Talheim', name: 'Preisanpassung Strom', ordner: 'Verträge', eingang: '2026-10-05T10:00', betraege: m(58.5, 'Vertragsnr.: 4711-A') },
    { von: 'Netz Beispiel', name: 'Internet', ordner: 'Verträge', eingang: '2026-02-01T10:00', betraege: m(20) },
    { von: 'Netz Beispiel', name: 'Internet', ordner: 'Verträge', eingang: '2026-09-01T10:00', betraege: m(25) },
  ]);
  const t = T.tabelle('abos');
  assert.equal(t.zeilen.length, 3, 'Strom, Gas, Internet'); assert.equal(t.summen[0].wert, 58.5 + 30 + 25, 'Strom 58,50 + Gas 30 + Internet 25');
});
test('Rechnungen: eine vorgemerkte Rechnung ist noch offen, in der Karte wie in der Tabelle', () => {
  const a = ablageNeu('Rechnungen'); heute('2026-11-13'); rechnungenAnlegen(a, [{ stand: 'vorgemerkt', betraege: [R(87.4, '2026-11-28')] }]);
  assert.equal(P.ablageLesen().ordner.find((o) => o.name === 'Rechnungen').offen.summe, 87.4); assert.equal(T.tabelle('rechnungen').summen[0].wert, 87.4);
  assert.equal(T.tabelle('rechnungen').summen[2].zahl, 0, 'noch nicht in 7 Tagen fällig');
});
test('Rechnungen: eine vorgemerkte Rechnung nach der Frist ist überfällig und bleibt als vorgemerkt erkennbar', () => {
  const a = ablageNeu('Rechnungen'); heute('2026-11-13'); rechnungenAnlegen(a, [{ stand: 'vorgemerkt', betraege: [R(87.4, '2026-11-10')] }, { stand: 'vorgemerkt', betraege: [R(10, '2026-11-15')] }]);
  const t = T.tabelle('rechnungen'); assert.equal(t.summen[1].wert, 87.4); assert.equal(t.summen[1].zahl, 1); assert.equal(t.summen[0].wert, 97.4);
  assert.equal(t.summen[2].wert, 10, 'Fällig in 7 Tagen zählt Vorgemerktes mit');
  assert.ok(t.zeilen.every((z) => z.vorgemerkt === true)); assert.equal(t.zeilen.find((z) => z.betrag === 87.4).stand, 'überfällig');
});

test('Abos: Vertragsnummer vor Kundennummer, Nummern brauchen eine Ziffer', () => {
  const v = T.vertragSchluessel;
  const strom = v({ absender: 'Stadtwerke Talheim', titel: 'Strom Abschlag', _text: 'Kundennummer 104233\nZählpunkt AT0010000000000000001000004711' }, {});
  const gas = v({ absender: 'Stadtwerke Talheim', titel: 'Gas Abschlag', _text: 'Kundennummer 104233\nZählpunktnummer AT0010000000000000001000009922' }, {});
  assert.notEqual(strom, gas, 'gleiche Kundennummer, verschiedene Zählpunkte: zwei Verträge');
  const erhoehung = v({ absender: 'Stadtwerke Talheim', titel: 'Preisanpassung', _text: 'Ihr Zählpunkt: AT0010000000000000001000004711\nneuer Abschlag' }, {});
  assert.equal(erhoehung, strom, 'Preisanpassung mit demselben Zählpunkt gehört zum Strom-Vertrag');
  assert.equal(v({ absender: 'Netzwelt', titel: 'Rechnung', _text: 'Kundenservice erreichbar\nKundennummer: 55-1234' }, {}), 'netzwelt|nr:55-1234', 'ein Wort ohne Ziffer ist keine Nummer');
});

test('Ablage: Windows-Sonderzeichen, Endpunkte und Gerätenamen', () => {
  const a = ablageNeu('Rechnungen'); let i = 0;
  for (const [titel, erwartet] of [['a"*?<>|b', 'a-b'], ['Ende. ', 'Ende'], ...['CON', 'PRN', 'AUX', 'NUL', 'COM1', 'COM9', 'LPT1', 'LPT9', 'con.txt'].map((n) => [n, '_' + n])]) {
    const id = `w${++i}.txt`; writeFileSync(join(a, P.KORB, id), 'Probe');
    const r = P.postenAblegen({ ordner: P.KORB, id, nach: 'Rechnungen', felder: { titel } });
    assert.equal(r.id, erwartet); assert.ok(existsSync(join(a, r.ordner, r.id, id)));
  }
});
