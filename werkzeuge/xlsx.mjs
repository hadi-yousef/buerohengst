import { deflateRawSync } from 'node:zlib';

const ZAHLENARTEN = new Set(['zahl', 'ganz', 'euro']);
const GRENZE = 1e15;
const ZEICHEN_MAX = 32767;
const SPALTEN_MAX = 16384, ZEILEN_MAX = 1048576;


const UNERLAUBT = /[\x00-\x08\x0B-\x1F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const saubern = (s) => String(s).replace(/\r\n?/g, '\n').replace(UNERLAUBT, '');

function zahlVon(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
  return Number.isFinite(n) && Math.abs(n) < GRENZE ? n : null;
}
function datumVon(s) {
  const g = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!g) return null;
  const [j, m, t] = [Number(g[1]), Number(g[2]), Number(g[3])];
  const d = new Date(Date.UTC(j, m - 1, t));
  if (d.getUTCFullYear() !== j || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== t) return null;
  return Date.UTC(j, m - 1, t) >= Date.UTC(1900, 2, 1) ? { j, m, t } : null;
}
const serie = ({ j, m, t }) => Math.round((Date.UTC(j, m - 1, t) - Date.UTC(1899, 11, 30)) / 864e5);

function lesen(art, v) {
  if (v === null || v === undefined || v === '') return { t: 'leer' };
  if (art === 'wahr' && typeof v === 'boolean') return { t: 'text', s: v ? 'Ja' : 'Nein' };
  if (ZAHLENARTEN.has(art)) { const n = zahlVon(v); if (n !== null) return { t: 'zahl', n }; }
  if (art === 'datum' && typeof v === 'string') { const d = datumVon(v); if (d) return { t: 'datum', d }; }
  return { t: 'text', s: saubern(v).slice(0, ZEICHEN_MAX) };
}

function zahlText(n) {
  if (Object.is(n, -0) || n === 0) return '0';
  const s = String(n);
  if (!/e/i.test(s)) return s;
  return n.toFixed(12).replace(/\.?0+$/, '');
}
const cent = (n) => Math.round(Number((n * 100).toPrecision(15)));
function centText(c, feste = false) {
  const a = Math.abs(c), ganz = Math.trunc(a / 100), rest = a % 100;
  const nachkomma = feste ? `.${String(rest).padStart(2, '0')}` : rest ? `.${String(rest).padStart(2, '0')}`.replace(/0$/, '') : '';
  return (c < 0 ? '-' : '') + ganz + nachkomma;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const KOPF = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKGREL = 'http://schemas.openxmlformats.org/package/2006/relationships';

function spaltenName(i) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function blattNamen(blaetter) {
  const belegt = new Set(), aus = [];
  const kuerzen = (s, max) => { let k = s.slice(0, max); if (/[\uD800-\uDBFF]$/.test(k)) k = k.slice(0, -1); return k.trim(); };
  blaetter.forEach((b, i) => {
    let name = saubern(b?.name ?? '').replace(/[\[\]:*?/\\]/g, '-').replace(/[\n\t]/g, ' ').trim().replace(/^'+|'+$/g, '');
    name = kuerzen(name, 31) || `Blatt ${i + 1}`;
    for (let k = 2; belegt.has(name.toLowerCase()); k++) { const ende = ` (${k})`; name = kuerzen(name.replace(/ \(\d+\)$/, ''), 31 - ende.length) + ende; }
    belegt.add(name.toLowerCase());
    aus.push(name);
  });
  return aus;
}

const ST = { normal: 0, kopf: 1, zahl: 2, ganz: 3, euro: 4, datum: 5, umbruch: 6, summeText: 7, summeZahl: 8, summeGanz: 9, summeEuro: 10 };
const STYLES = `${KOPF}<styleSheet xmlns="${NS_MAIN}">
<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00 &quot;€&quot;"/><numFmt numFmtId="165" formatCode="dd\\.mm\\.yyyy"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7E6E6"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="11">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="4" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="3" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function blattXml(b, name, nr, zeichen) {
  const spalten = Array.isArray(b?.spalten) ? b.spalten : [];
  const zeilen = Array.isArray(b?.zeilen) ? b.zeilen : [];
  const nsp = spalten.length, nz = zeilen.length;
  if (nsp > SPALTEN_MAX || nz + 2 > ZEILEN_MAX) throw new RangeError(`Blatt „${name}“ ist zu groß für Excel`);
  const art = spalten.map((s) => s?.art);
  const summen = [...new Set(Array.isArray(b?.summe) ? b.summe : [])].filter((i) => Number.isInteger(i) && i >= 0 && i < nsp && ZAHLENARTEN.has(art[i]))
    .sort((a, c) => a - c);
  const mitSumme = summen.length > 0 && nz > 0;
  const textNr = (s) => { let i = zeichen.index.get(s); if (i === undefined) { i = zeichen.liste.length; zeichen.index.set(s, i); zeichen.liste.push(s); } zeichen.verweise++; return i; };
  const breiten = spalten.map((s) => Math.min(60, Math.max(8, (saubern(s?.titel ?? '').length) + 3)));
  const letzteZeile = 1 + nz + (mitSumme ? 1 : 0);
  const zellText = (ref, s, stil) => `<c r="${ref}"${stil ? ` s="${stil}"` : ''} t="s"><v>${textNr(s)}</v></c>`;

  const reihen = [];
  let zellen = '';
  spalten.forEach((s, c) => { const t = saubern(s?.titel ?? '').slice(0, ZEICHEN_MAX); if (t !== '') zellen += zellText(`${spaltenName(c)}1`, t, ST.kopf); else zellen += `<c r="${spaltenName(c)}1" s="${ST.kopf}"/>`; });
  reihen.push(`<row r="1">${zellen}</row>`);
  const summeCent = new Map(summen.map((i) => [i, 0]));
  zeilen.forEach((zeile, z) => {
    const r = z + 2;
    let xml = '';
    for (let c = 0; c < nsp; c++) {
      const ref = `${spaltenName(c)}${r}`, w = lesen(art[c], Array.isArray(zeile) ? zeile[c] : undefined);
      if (w.t === 'leer') continue;
      if (w.t === 'zahl') {
        const ganz = Number.isInteger(w.n);
        const stil = art[c] === 'euro' ? ST.euro : art[c] === 'ganz' && ganz ? ST.ganz : ST.zahl;
        xml += `<c r="${ref}" s="${stil}"><v>${zahlText(w.n)}</v></c>`;
        if (summeCent.has(c)) summeCent.set(c, summeCent.get(c) + cent(w.n));
      } else if (w.t === 'datum') xml += `<c r="${ref}" s="${ST.datum}"><v>${serie(w.d)}</v></c>`;
      else xml += zellText(ref, w.s, w.s.includes('\n') ? ST.umbruch : ST.normal);
      if (w.t !== 'text') breiten[c] = Math.max(breiten[c], w.t === 'datum' ? 12 : zahlText(w.n).length + 5);
      else breiten[c] = Math.min(60, Math.max(breiten[c], ...w.s.split('\n').map((l) => l.length + 2)));
    }
    reihen.push(`<row r="${r}">${xml}</row>`);
  });
  if (mitSumme) {
    const r = nz + 2;
    const label = [...Array(nsp).keys()].find((i) => !summeCent.has(i));
    let xml = '';
    for (let c = 0; c < nsp; c++) {
      const ref = `${spaltenName(c)}${r}`;
      if (summeCent.has(c)) {
        const stil = art[c] === 'euro' ? ST.summeEuro : art[c] === 'ganz' ? ST.summeGanz : ST.summeZahl, sp = spaltenName(c);
        xml += `<c r="${ref}" s="${stil}"><f>SUM(${sp}2:${sp}${nz + 1})</f><v>${centText(summeCent.get(c))}</v></c>`;
        breiten[c] = Math.max(breiten[c], centText(summeCent.get(c), true).length + 5);
      } else if (c === label) xml += zellText(ref, 'Summe', ST.summeText);
      else xml += `<c r="${ref}" s="${ST.summeText}"/>`;
    }
    reihen.push(`<row r="${r}">${xml}</row>`);
  }
  const cols = nsp ? `<cols>${spalten.map((s, c) => {
    const w = Number.isFinite(s?.breite) && s.breite > 0 ? Math.min(255, s.breite) : breiten[c];
    return `<col min="${c + 1}" max="${c + 1}" width="${Number(w.toFixed(2))}" customWidth="1"/>`;
  }).join('')}</cols>` : '';
  const bis = nsp ? `${spaltenName(nsp - 1)}${letzteZeile}` : 'A1';
  const filterBis = nsp ? `${spaltenName(nsp - 1)}${1 + nz}` : null;
  const xml = `${KOPF}<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">
<dimension ref="A1:${bis}"/>
<sheetViews><sheetView workbookViewId="0"${nr === 0 ? ' tabSelected="1"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
${cols}<sheetData>${reihen.join('\n')}</sheetData>${filterBis ? `<autoFilter ref="A1:${filterBis}"/>` : ''}
</worksheet>`;
  return { xml, filter: filterBis ? `'${name.replace(/'/g, "''")}'!$A$1:$${spaltenName(nsp - 1)}$${1 + nz}` : null };
}

const CRC_TABELLE = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABELLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function dosZeit(d) {
  const j = Math.min(2107, Math.max(1980, d.getFullYear()));
  return { zeit: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), datum: ((j - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}
export function zip(dateien, zeit = new Date()) {
  const { zeit: dz, datum: dd } = dosZeit(zeit);
  const teile = [], zentral = [];
  let ort = 0;
  for (const [pfad, inhalt] of dateien) {
    const name = Buffer.from(pfad, 'utf8'), roh = Buffer.isBuffer(inhalt) ? inhalt : Buffer.from(inhalt, 'utf8');
    const gepackt = deflateRawSync(roh, { level: 9 });
    const [daten, methode] = gepackt.length < roh.length ? [gepackt, 8] : [roh, 0];
    const crc = crc32(roh);
    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0); lokal.writeUInt16LE(20, 4); lokal.writeUInt16LE(0x0800, 6); lokal.writeUInt16LE(methode, 8);
    lokal.writeUInt16LE(dz, 10); lokal.writeUInt16LE(dd, 12); lokal.writeUInt32LE(crc, 14); lokal.writeUInt32LE(daten.length, 18);
    lokal.writeUInt32LE(roh.length, 22); lokal.writeUInt16LE(name.length, 26); lokal.writeUInt16LE(0, 28);
    const z = Buffer.alloc(46);
    z.writeUInt32LE(0x02014b50, 0); z.writeUInt16LE(20, 4); z.writeUInt16LE(20, 6); z.writeUInt16LE(0x0800, 8); z.writeUInt16LE(methode, 10);
    z.writeUInt16LE(dz, 12); z.writeUInt16LE(dd, 14); z.writeUInt32LE(crc, 16); z.writeUInt32LE(daten.length, 20); z.writeUInt32LE(roh.length, 24);
    z.writeUInt16LE(name.length, 28); z.writeUInt32LE(ort, 42);
    zentral.push(z, name);
    teile.push(lokal, name, daten);
    ort += 30 + name.length + daten.length;
  }
  const zentralGroesse = zentral.reduce((s, b) => s + b.length, 0);
  if (dateien.length > 0xffff || ort + zentralGroesse > 0xffffffff) throw new RangeError('ZIP zu groß');
  const ende = Buffer.alloc(22);
  ende.writeUInt32LE(0x06054b50, 0); ende.writeUInt16LE(dateien.length, 8); ende.writeUInt16LE(dateien.length, 10);
  ende.writeUInt32LE(zentralGroesse, 12); ende.writeUInt32LE(ort, 16);
  return Buffer.concat([...teile, ...zentral, ende]);
}

export function xlsx(blaetter, { titel = 'Tabellen', autor = 'Bürohengst', zeit = new Date() } = {}) {
  const z = zeit instanceof Date && !Number.isNaN(zeit.getTime()) ? zeit : new Date();
  const liste = Array.isArray(blaetter) && blaetter.length ? blaetter : [{ name: 'Tabelle', spalten: [], zeilen: [] }];
  const namen = blattNamen(liste);
  const zeichen = { index: new Map(), liste: [], verweise: 0 };
  const sheets = liste.map((b, i) => blattXml(b, namen[i], i, zeichen));
  const n = liste.length;
  const iso = z.toISOString().slice(0, 19) + 'Z';

  const sst = `${KOPF}<sst xmlns="${NS_MAIN}" count="${zeichen.verweise}" uniqueCount="${zeichen.liste.length}">${zeichen.liste.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`;
  const arbeitsmappe = `${KOPF}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><workbookPr/><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="17000"/></bookViews>
<sheets>${namen.map((name, i) => `<sheet name="${esc(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
${sheets.some((s) => s.filter) ? `<definedNames>${sheets.map((s, i) => (s.filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${esc(s.filter)}</definedName>` : '')).join('')}</definedNames>` : ''}
<calcPr calcId="191029"/></workbook>`;
  const beziehungen = `${KOPF}<Relationships xmlns="${NS_PKGREL}">${namen.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}`
    + `<Relationship Id="rId${n + 1}" Type="${NS_REL}/styles" Target="styles.xml"/><Relationship Id="rId${n + 2}" Type="${NS_REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;
  const typen = `${KOPF}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
    + `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`
    + namen.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
    + `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
    + `<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>`
    + `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>`
    + `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;
  const wurzelBez = `${KOPF}<Relationships xmlns="${NS_PKGREL}"><Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/>`
    + `<Relationship Id="rId2" Type="${NS_PKGREL}/metadata/core-properties" Target="docProps/core.xml"/>`
    + `<Relationship Id="rId3" Type="${NS_REL}/extended-properties" Target="docProps/app.xml"/></Relationships>`;
  const kern = `${KOPF}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`
    + `<dc:title>${esc(saubern(titel))}</dc:title><dc:creator>${esc(saubern(autor))}</dc:creator><cp:lastModifiedBy>${esc(saubern(autor))}</cp:lastModifiedBy>`
    + `<dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>`;
  const app = `${KOPF}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Bürohengst</Application></Properties>`;

  return zip([
    ['[Content_Types].xml', typen], ['_rels/.rels', wurzelBez], ['docProps/core.xml', kern], ['docProps/app.xml', app],
    ['xl/workbook.xml', arbeitsmappe], ['xl/_rels/workbook.xml.rels', beziehungen], ['xl/styles.xml', STYLES], ['xl/sharedStrings.xml', sst],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, s.xml]),
  ], z);
}

const pad2 = (n) => String(n).padStart(2, '0');
function csvFeld(art, v) {
  const w = lesen(art, v);
  if (w.t === 'leer') return '';
  if (w.t === 'zahl') {
    if (art === 'ganz' && Number.isInteger(w.n)) return String(w.n === 0 ? 0 : w.n);
    return centText(cent(w.n), true).replace('.', ',');
  }
  if (w.t === 'datum') return `${pad2(w.d.t)}.${pad2(w.d.m)}.${String(w.d.j).padStart(4, '0')}`;
  return /^[=+\-@\t\r]/.test(w.s) || /^[=+\-@\t\r]/.test(String(v)) ? `'${w.s}` : w.s;
}
const csvQuote = (s) => (/[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

export function csv(spalten, zeilen) {
  const sp = Array.isArray(spalten) ? spalten : [];
  const art = sp.map((s) => s?.art);
  const kopf = sp.map((s) => csvQuote(csvFeld('text', s?.titel ?? '')));
  const daten = (Array.isArray(zeilen) ? zeilen : []).map((zeile) => sp.map((_, c) => csvQuote(csvFeld(art[c], Array.isArray(zeile) ? zeile[c] : undefined))));
  return '﻿' + [kopf, ...daten].map((r) => r.join(';') + '\r\n').join('');
}
