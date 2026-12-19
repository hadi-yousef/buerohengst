import { appendFileSync, unlinkSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync, createReadStream, openSync, readSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, extname, isAbsolute, join, relative } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { pipeline } from 'node:stream';
import { DATEN, WURZEL } from './stand.mjs';
import { darunter, laufen, oeffnen, pdftoppm, zeigen } from './plattform.mjs';
import { betragFormen, euro, heuteLokal, ibanOk, ibanRoh, istDatum, stehtIn, tageZwischen } from '../public/post-zeit.js';
import { mailZerlegen } from './mime.mjs';
import { GEFAEHRLICH, LESBAR } from './lesen.mjs';
import { gesichertAblegen, gesichertListe, gesichertWeg, suchenSatz, sucheApi } from './suche.mjs';
import { aktenApi } from './akten.mjs';

export const KORB = 'Eingangskorb';
export const ARTEN = { rechnung: 'Rechnung', behoerde: 'Behörde', versicherung: 'Versicherung', bank: 'Bank', vertrag: 'Vertrag', termin: 'Termin',
  arbeit: 'Arbeit', bestellung: 'Bestellung', privat: 'Privat', werbung: 'Werbung', betrug: 'Betrug?', sonstiges: 'Sonstiges' };
export const STAENDE = ['neu', 'gelesen', 'vorgemerkt', 'im-kalender', 'erledigt', 'abgelegt'];
export const QUELLEN = ['brief', 'mail', 'scan', 'hand', 'datei'];
export const BETRAGARTEN = ['rechnung', 'bezahlt', 'gutschrift', 'abbuchung', 'laufend', 'betrag'];
export const RHYTHMEN = ['einmalig', 'monatlich', 'vierteljaehrlich', 'halbjaehrlich', 'jaehrlich'];
const BETRAGWAS = { rechnung: 'Rechnungsbetrag', bezahlt: 'Bezahlt', gutschrift: 'Gutschrift', abbuchung: 'Abbuchung', laufend: 'Laufender Preis', betrag: 'Betrag' };
const RUHIG = ['erledigt', 'abgelegt'];
export const UEBLICH = [[KORB, null], ['Rechnungen', 'rechnung'], ['Behörden', 'behoerde'], ['Versicherungen', 'versicherung'], ['Verträge und Abos', 'vertrag'],
  ['Bank', 'bank'], ['Termine', 'termin'], ['Arbeit und Kunden', 'arbeit'], ['Bestellungen', 'bestellung'], ['Privat', 'privat'], ['Werbung', 'werbung'],
  ['Verdächtig', 'betrug'], ['Sonstiges', 'sonstiges']];
const LOSE = LESBAR;
const GROESSTE_DATEI = 60e6;

const engineJson = () => { try { return JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')); } catch { return {}; } };
export function ablageOrt() { const p = process.env.ENGINE_ABLAGE_ORDNER || engineJson().ordner?.ablage || 'ablage'; return isAbsolute(p) ? p : join(DATEN, p); }
export const heute = () => (istDatum(process.env.ENGINE_HEUTE ?? '') ? process.env.ENGINE_HEUTE : heuteLokal());
function anzeigeOrt(p) {
  const unter = (w) => { const x = relative(w, p); return !!x && !x.startsWith('..') && !isAbsolute(x); };
  return unter(WURZEL) ? `${relative(WURZEL, p)}/` : unter(tmpdir()) || unter('/private/var/folders') ? `${basename(p)}/` : unter(homedir()) ? `~/${relative(homedir(), p)}/` : `${p}/`;
}
export const nameOk = (n) => typeof n === 'string' && n.length > 0 && n.length <= 120 && n === n.trim() && !n.startsWith('.') && !/[\\/:\x00-\x1f]/.test(n);
const fehler = (text, code) => Object.assign(new Error(text), { code });
const lesbar = (p) => { try { const o = JSON.parse(readFileSync(p, 'utf8')); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch { return null; } };
const text = (x, n) => ((typeof x === 'string' && x !== '') || (typeof x === 'number' && Number.isFinite(x)) ? String(x).slice(0, n) : null);
const zahl = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && /^-?\d+([.,]\d+)?$/.test(x.trim()) ? Number(x.trim().replace(',', '.')) : null);
const tag = (x) => (istDatum(String(x ?? '').slice(0, 10)) ? String(x).slice(0, 10) : null);
const zeitpunkt = (x) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(x ?? '')) && istDatum(String(x).slice(0, 10)) ? String(x).slice(0, 16) : tag(x));
const lokalZeit = (ms) => { const d = new Date(ms); return `${heuteLokal(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const uhrZeit = (x) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(x ?? '')); return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null; };
const liste = (x, n = 12) => (Array.isArray(x) ? x.slice(0, n).filter((y) => y && typeof y === 'object') : []);

function ordnerPfad(name) {
  if (!nameOk(name)) return null;
  const w = ablageOrt(), p = join(w, name);
  try { return statSync(p).isDirectory() && darunter(realpathSync(w), realpathSync(p)) ? p : null; } catch { return null; }
}
function postenOrt(ordner, id) {
  const o = ordnerPfad(ordner); if (!o || !nameOk(id)) return null;
  const p = join(o, id);
  try {
    const s = statSync(p); if (!darunter(realpathSync(o), realpathSync(p))) return null;
    if (s.isDirectory()) return existsSync(join(p, 'posten.json')) ? { pfad: p, lose: false } : null;
    return s.isFile() && LOSE[extname(id).toLowerCase()] ? { pfad: p, lose: true } : null;
  } catch { return null; }
}
export function postenDatei(ordner, id) {
  const p = postenOrt(ordner, id); if (!p) return null;
  if (p.lose) return p.pfad;
  const d = lesbar(join(p.pfad, 'posten.json'))?.datei;
  try { return nameOk(d) && statSync(join(p.pfad, d)).isFile() ? join(p.pfad, d) : null; } catch { return null; }
}

const DATEIART = (name) => LOSE[extname(String(name ?? '')).toLowerCase()] ?? null;
function ausJson(roh, { id, ordner, mtime }) {
  const r = roh ?? {};
  const betraege = liste(r.betraege).map((b) => {
    const rh = RHYTHMEN.includes(b.rhythmus) ? b.rhythmus : b.monatlich === true ? 'monatlich' : 'einmalig';
    const art = BETRAGARTEN.includes(b.art) ? b.art : b.faellig ? 'rechnung' : rh !== 'einmalig' ? 'laufend' : 'betrag';
    return { was: text(b.was, 60) ?? BETRAGWAS[art], art, betrag: zahl(b.betrag), waehrung: (text(b.waehrung, 3) ?? 'EUR').toUpperCase(), faellig: tag(b.faellig), datum: tag(b.datum),
      iban: b.iban ? ibanRoh(b.iban).slice(0, 34) : null, ibanOk: b.iban ? ibanOk(b.iban) : null, rhythmus: rh, monatlich: rh === 'monatlich', zweck: text(b.zweck, 120), stelle: text(b.stelle, 200) };
  }).filter((b) => b.betrag !== null);
  const fristen = liste(r.fristen).map((f) => ({ was: text(f.was, 60) ?? 'Frist', datum: tag(f.datum), grundlage: text(f.grundlage, 200), stelle: text(f.stelle, 200) })).filter((f) => f.datum);
  const termine = liste(r.termine).map((t) => ({ was: text(t.was, 60) ?? 'Termin', datum: tag(t.datum), uhr: uhrZeit(t.uhr),
    ort: text(t.ort, 80), stelle: text(t.stelle, 200) })).filter((t) => t.datum);
  const datei = nameOk(r.datei) ? r.datei : null;
  const bh = r.buerohengst;
  return {
    id, ordner, lose: false, titel: text(r.titel, 160) ?? id, absender: text(r.absender, 80), absender_zeile: text(r.absender_zeile, 100),
    art: ARTEN[r.art] ? r.art : null, quelle: QUELLEN.includes(r.quelle) ? r.quelle : null, konto: text(r.konto, 40), dringlichkeit: ['sofort', 'bald', 'ablegen'].includes(r.dringlichkeit) ? r.dringlichkeit : null,
    eingang: zeitpunkt(r.eingang) ?? lokalZeit(mtime), datum: tag(r.datum), worum: text(r.worum, 300), betraege, fristen, termine,
    stand: STAENDE.includes(r.stand) ? r.stand : 'gelesen', braucht: text(r.braucht, 200), verdacht: text(r.verdacht, 200), entwurf: !!(r.entwurf && typeof r.entwurf === 'object' && r.entwurf.text),
    datei, dateiArt: datei ? DATEIART(datei) : null, anhaenge: liste(r.anhaenge?.map?.((n) => ({ n })) ?? [], 20).map((x) => x.n).filter(nameOk),
    doppelt: r.doppelt && nameOk(r.doppelt.ordner) && nameOk(r.doppelt.id) ? { ordner: r.doppelt.ordner, id: r.doppelt.id } : null, sha256: /^[0-9a-f]{64}$/.test(r.sha256 ?? '') ? r.sha256 : null,
    buerohengst: bh && typeof bh === 'object' ? { modell: text(bh.modell, 60), zeit: zeitpunkt(bh.zeit), sek: zahl(bh.sek),
      grund: text(bh.ordnerGrund, 160), hinweise: liste(bh.hinweise?.map?.((h) => ({ h })) ?? [], 8).map((x) => text(x.h, 200)).filter(Boolean) } : null,
  };
}
function postenAusOrdner(pfad, id, ordner) {
  const j = join(pfad, id, 'posten.json'); let st; try { st = statSync(j); } catch { return null; }
  const roh = lesbar(j); if (!roh) return null;
  const p = ausJson(roh, { id, ordner, mtime: st.mtimeMs }); p._text = String(roh.text ?? '').slice(0, 50000);
  if (p.datei && !existsSync(join(pfad, id, p.datei))) { p.datei = null; p.dateiArt = null; }
  return p;
}
export function mailLesen(roh) {
  const m = mailZerlegen(roh);
  return { betreff: text(m.betreff, 160), absender: text(m.vonName || m.vonAdresse, 80), absender_zeile: text(m.vonAdresse, 100), datum: m.datum ? lokalZeit(m.datum.getTime()) : null, text: m.text.slice(0, 50000) };
}
export function zeitAusName(n, mtime) {
  const m = /(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?:[ _T-]+(\d{2})[.:_-]?(\d{2}))?/.exec(String(n ?? ''));
  if (!m || !istDatum(`${m[1]}-${m[2]}-${m[3]}`)) return null;
  const d = `${m[1]}-${m[2]}-${m[3]}`;
  if (m[4] && +m[4] < 24 && +m[5] < 60) return `${d}T${m[4]}:${m[5]}`;
  return mtime && lokalZeit(mtime).startsWith(d) ? lokalZeit(mtime) : `${d}T00:00`;
}
function losePosten(pfad, id, ordner) {
  let st; try { st = statSync(join(pfad, id)); } catch { return null; }
  const art = DATEIART(id), titel = id.slice(0, id.length - extname(id).length);
  const p = { id, ordner, lose: true, titel, absender: null, absender_zeile: null, art: null, quelle: art === 'mail' ? 'mail' : art === 'text' ? 'hand' : art === 'bild' || /^scan|[\s_-]scan/i.test(id) ? 'scan' : 'datei', konto: null, dringlichkeit: null, anhaenge: [], doppelt: null, sha256: null, buerohengst: null,
    eingang: zeitAusName(id, st.mtimeMs) ?? lokalZeit(st.mtimeMs), datum: null, worum: null, betraege: [], fristen: [], termine: [], stand: 'neu', braucht: null, verdacht: null, entwurf: false,
    datei: id, dateiArt: art, _text: '' };
  if (art === 'mail' || art === 'text') {
    let b = Buffer.alloc(0); try { const fd = openSync(join(pfad, id), 'r'); try { const puf = Buffer.alloc(Math.min(st.size, 262144)); b = puf.subarray(0, readSync(fd, puf, 0, puf.length, 0)); } finally { closeSync(fd); } } catch { }
    if (art === 'mail') { const m = mailLesen(b); Object.assign(p, { titel: m.betreff ?? titel, absender: m.absender, absender_zeile: m.absender_zeile, eingang: m.datum ?? p.eingang, _text: m.text }); }
    else p._text = b.toString('utf8').slice(0, 50000);
  }
  return p;
}

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '');
function marken(p) {
  const b = [], o = [];
  for (const x of p.betraege) { b.push(x.stelle, ...betragFormen(x.betrag), x.iban); }
  for (const x of [...p.fristen, ...p.termine]) { const [j, m, t] = x.datum.split('-'); o.push(x.stelle, `${t}.${m}.${j}`); }
  const f = (l) => l.filter(Boolean).map(norm).filter((s) => s.length >= 4);
  return { b: f(b), o: f(o) };
}
export function zeilenMitMarken(t, p) {
  const m = marken(p);
  return String(t ?? '').split(/\r?\n/).map((z) => z.replace(/\s+$/, '')).map((z) => { const n = norm(z); return { t: z, mark: m.o.some((s) => stehtIn(n, s)) ? 'o' : m.b.some((s) => stehtIn(n, s)) ? 'b' : null }; });
}
function vorschau(p) {
  const z = zeilenMitMarken(p._text, p).filter((x) => x.t.trim());
  return z.filter((x, i) => i < 2 || x.mark).slice(0, 7).map((x) => ({ t: x.t.trim().slice(0, 80), mark: x.mark }));
}

function rechnen(p, h) {
  const aktiv = !RUHIG.includes(p.stand), zaehlt = aktiv && !p.verdacht, k = [];
  for (const f of p.fristen) { f.tage = tageZwischen(h, f.datum); if (zaehlt) k.push({ datum: f.datum, tage: f.tage, art: 'frist', was: f.was }); }
  for (const t of p.termine) { t.tage = tageZwischen(h, t.datum); if (zaehlt && t.tage >= 0) k.push({ datum: t.datum, tage: t.tage, art: 'termin', was: t.uhr ?? t.was, uhr: t.uhr }); }
  for (const b of p.betraege) if (b.faellig) { b.tage = tageZwischen(h, b.faellig); if (zaehlt && !b.monatlich && b.art === 'rechnung') k.push({ datum: b.faellig, tage: b.tage, art: 'zahlung', was: euro(b.betrag, b.waehrung) }); }
  p.naechste = k.sort((a, b) => a.datum.localeCompare(b.datum) || (a.uhr ?? '').localeCompare(b.uhr ?? ''))[0] ?? null;
  const offen = zaehlt && !p.doppelt ? p.betraege.filter((b) => b.art === 'rechnung' && b.faellig && !b.monatlich && b.waehrung === 'EUR') : [];
  p.offenZahl = offen.length; p.offen = offen.reduce((s, b) => s + Math.round(b.betrag * 100), 0) / 100;
  p.neuHeute = tageZwischen(p.eingang, h) === 0;
  p.brauchtDich = aktiv && !!(p.braucht || p.verdacht);
  return p;
}
function zusammenfassen(name, info, drin) {
  const naechste = drin.filter((p) => p.naechste).map((p) => ({ ...p.naechste, posten: p.id })).sort((a, b) => a.datum.localeCompare(b.datum))[0] ?? null;
  const neueste = [...drin].sort((a, b) => b.eingang.localeCompare(a.eingang) || a.id.localeCompare(b.id, 'de'));
  return {
    id: name, name, korb: name === KORB, akte: info.art === 'akte', art: ARTEN[info.art] ? info.art : null, rot: info.farbe === 'rot' || info.art === 'betrug', beschreibung: text(info.beschreibung, 120),
    zahl: drin.length, neu: drin.filter((p) => p.stand === 'neu').length, neuHeute: drin.filter((p) => p.neuHeute).length, braucht: drin.filter((p) => p.brauchtDich).length,
    offen: { zahl: drin.reduce((s, p) => s + p.offenZahl, 0), summe: drin.reduce((s, p) => s + Math.round(p.offen * 100), 0) / 100 }, naechste,
    vorne: neueste.slice(0, 2).map((p) => p.id), zuletzt: neueste.slice(0, 3).map((p) => p.id),
    geaendert: drin.reduce((m, p) => (p.eingang > m ? p.eingang : m), ''),
  };
}
function doppeltePruefen(alle) {
  const je = new Map();
  for (const p of alle) if (!p.lose && p.sha256) { if (!je.has(p.sha256)) je.set(p.sha256, []); je.get(p.sha256).push(p); }
  for (const l of je.values()) {
    if (!l.some((p) => p.doppelt)) continue;
    let orig = l.find((p) => !p.doppelt);
    if (!orig) { orig = [...l].sort((a, b) => a.eingang.localeCompare(b.eingang) || a.id.localeCompare(b.id, 'de'))[0]; orig.doppelt = null; }
    for (const p of l) if (p.doppelt) p.doppelt = { ordner: orig.ordner, id: orig.id };
  }
}
export function allesLesen() {
  const w = ablageOrt(), h = heute();
  let namen; try { namen = readdirSync(w, { withFileTypes: true }); } catch { return { h, w, da: false, ordner: [], posten: [] }; }
  const ordner = [], posten = [], gesammelt = [];
  for (const e of namen) {
    if (!e.isDirectory() || !nameOk(e.name)) continue;
    const pfad = join(w, e.name), drin = [];
    let inhalt; try { inhalt = readdirSync(pfad, { withFileTypes: true }); } catch { continue; }
    for (const x of inhalt) {
      if (!nameOk(x.name)) continue;
      const p = x.isDirectory() ? postenAusOrdner(pfad, x.name, e.name) : x.isFile() && DATEIART(x.name) ? losePosten(pfad, x.name, e.name) : null;
      if (p) drin.push(p);
    }
    gesammelt.push({ name: e.name, pfad, drin });
  }
  doppeltePruefen(gesammelt.flatMap((g) => g.drin));
  for (const g of gesammelt) { for (const p of g.drin) rechnen(p, h); posten.push(...g.drin); ordner.push(zusammenfassen(g.name, lesbar(join(g.pfad, 'ordner.json')) ?? {}, g.drin)); }
  ordner.sort((a, b) => (a.rot - b.rot) || ((a.zahl ? 0 : 1) - (b.zahl ? 0 : 1)) || b.geaendert.localeCompare(a.geaendert) || a.name.localeCompare(b.name, 'de'));
  return { h, w, da: true, ordner, posten };
}
const ohneText = ({ _text, ...p }) => ({ ...p, vorschau: _text ? vorschau({ ...p, _text }) : [] });
export function ablageLesen() {
  const a = allesLesen();
  return { heute: a.h, eingerichtet: a.da, ort: anzeigeOrt(a.w), ordner: a.ordner, posten: a.posten.map(ohneText), quellen: quellen(a) };
}
export function zahlen() { const a = allesLesen(); return { braucht: a.posten.filter((p) => p.brauchtDich).length, korb: a.posten.filter((p) => p.ordner === KORB).length }; }
let mailQuellen = () => [{ id: 'gmail', name: 'Gmail', verbunden: false, stand: 'nicht verbunden' }, { id: 'icloud', name: 'iCloud-Mail', verbunden: false, stand: 'nicht verbunden' }];
export function quellenAnbinden(fn) { mailQuellen = fn; }
function quellen(a) {
  return [...mailQuellen().map((q) => ({ id: q.id, name: q.name, verbunden: !!q.verbunden, stand: q.stand, adresse: q.adresse ?? null, zuletzt: q.zuletzt ?? null, fehler: q.fehler ?? null, abholen: q.abholen ?? 'auto', ordner: q.ordner ?? [], holt: !!q.holt })),
    { id: 'scanner', name: KORB, verbunden: a.ordner.some((o) => o.korb), stand: a.ordner.some((o) => o.korb) ? `${KORB} in ${anzeigeOrt(a.w)}` : `${KORB} fehlt` }];
}
export function postenEinzeln(ordner, id) {
  const o = postenOrt(ordner, id); if (!o) return null;
  const p = o.lose ? losePosten(dirname(o.pfad), id, ordner) : postenAusOrdner(dirname(o.pfad), id, ordner); if (!p) return null;
  rechnen(p, heute());
  const roh = o.lose ? null : lesbar(join(o.pfad, 'posten.json'));
  const e = roh?.entwurf && typeof roh.entwurf === 'object' ? { an: text(roh.entwurf.an, 120), betreff: text(roh.entwurf.betreff, 200), text: text(roh.entwurf.text, 20000) } : null;
  const { _text, ...rest } = p;
  return { ...rest, zeilen: zeilenMitMarken(_text, p).slice(0, 400), entwurf: e?.text ? e : null,
    protokoll: liste(roh?.protokoll, 400).slice(-20).map((x) => ({ zeit: text(x.zeit, 30), wer: text(x.wer, 40), was: text(x.was, 200) })) };
}
export function postenMitText(ordner, id) {
  const o = postenOrt(ordner, id); if (!o) return null;
  const p = o.lose ? losePosten(dirname(o.pfad), id, ordner) : postenAusOrdner(dirname(o.pfad), id, ordner); if (!p) return null;
  rechnen(p, heute());
  const { _text, ...rest } = p;
  return { ...rest, text: _text };
}
export function suchen(q) { return suchenSatz(q).treffer.map((t) => ({ ordner: t.ordner, id: t.id })); }

const HOERER = new Set();
export function beiAenderung(fn) { HOERER.add(fn); return () => HOERER.delete(fn); }
function protokollieren(e) {
  try { appendFileSync(join(ablageOrt(), '.protokoll.jsonl'), `${JSON.stringify({ zeit: new Date().toISOString(), ...e })}\n`); } catch { }
  for (const f of HOERER) try { f(e); } catch { }
}
function schreiben(datei, o) { const t = `${datei}.neu-${process.pid}`; writeFileSync(t, `${JSON.stringify(o, null, 2)}\n`); renameSync(t, datei); }
function eintragen(pfad, wer, was) {
  const d = join(pfad, 'posten.json'), r = lesbar(d); if (!r) return;
  r.protokoll = [...liste(r.protokoll, 1000), { zeit: new Date().toISOString(), wer, was }].slice(-100); schreiben(d, r);
}
function frei(ordner, name) {
  if (!existsSync(join(ordner, name))) return name;
  const e = extname(name), b = name.slice(0, name.length - e.length);
  for (let i = 2; i < 1000; i++) { const n = `${b} ${i}${e}`; if (!existsSync(join(ordner, n))) return n; }
  throw fehler('Kein freier Name im Ziel.', 409);
}
export function verschieben(ordner, id, nach, wer = 'Nutzer') {
  const p = postenOrt(ordner, id), z = ordnerPfad(nach);
  if (!p) throw fehler('Das Schriftstück gibt es nicht mehr.', 404);
  if (!z) throw fehler('Den Ordner gibt es nicht.', 404);
  if (dirname(p.pfad) === z) return { ordner: nach, id };
  const neu = frei(z, id); renameSync(p.pfad, join(z, neu));
  if (!p.lose) eintragen(join(z, neu), wer, `von „${ordner}“ nach „${nach}“ gelegt`);
  protokollieren({ wer, was: 'verschoben', von: ordner, nach, id, neu });
  const gelernt = !p.lose && wer === 'Nutzer' ? regelLernen(lesbar(join(z, neu, 'posten.json')), nach) : null;
  return { ordner: nach, id: neu, gelernt };
}
export function standSetzen(ordner, id, stand, wer = 'Nutzer') {
  if (!STAENDE.includes(stand)) throw fehler('Unbekannter Stand.', 400);
  const p = postenOrt(ordner, id); if (!p) throw fehler('Das Schriftstück gibt es nicht mehr.', 404);
  if (p.lose) throw fehler('Bürohengst hat dieses Schriftstück noch nicht gelesen.', 409);
  const d = join(p.pfad, 'posten.json'), r = lesbar(d); if (!r) throw fehler('posten.json ist nicht lesbar.', 409);
  const vorher = STAENDE.includes(r.stand) ? r.stand : 'gelesen';
  r.stand = stand; r.protokoll = [...liste(r.protokoll, 1000), { zeit: new Date().toISOString(), wer, was: `Stand ${vorher} → ${stand}` }].slice(-100);
  schreiben(d, r); protokollieren({ wer, was: 'stand', ordner, id, vorher, stand });
  return { stand, vorher };
}
export function ordnerNeu(name, { art = null, wer = 'Nutzer' } = {}) {
  const n = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!nameOk(n)) throw fehler('Der Name darf nicht leer sein, nicht mit „.“ anfangen und kein „/“ oder „:“ enthalten.', 400);
  const w = ablageOrt(), p = join(w, n); mkdirSync(w, { recursive: true });
  if (existsSync(p)) throw fehler(`„${n}“ gibt es schon.`, 409);
  mkdirSync(p); if (art && ARTEN[art]) writeFileSync(join(p, 'ordner.json'), `${JSON.stringify({ art, ...(art === 'betrug' ? { farbe: 'rot' } : {}) }, null, 2)}\n`);
  protokollieren({ wer, was: 'ordner-neu', ordner: n });
  return { id: n };
}
export function ueblicheAnlegen() { const da = new Set(allesLesen().ordner.map((o) => o.name.toLowerCase())); return UEBLICH.filter(([n]) => !da.has(n.toLowerCase())).map(([n, art]) => ordnerNeu(n, { art }).id); }
export function dateiAblegen(ordner, name, daten, wer = 'Nutzer') {
  const o = ordnerPfad(ordner); if (!o) throw fehler('Den Ordner gibt es nicht.', 404);
  const n = basename(String(name ?? '')).trim();
  if (!nameOk(n) || !DATEIART(n)) throw fehler('Hinzufügen geht mit PDF, Bildern (JPG, PNG, HEIC), Mails (.eml) und Text (.txt).', 400);
  if (!daten?.length) throw fehler('Die Datei ist leer.', 400);
  const ziel = frei(o, n); writeFileSync(join(o, ziel), daten, { flag: 'wx' });
  protokollieren({ wer, was: 'hinzugefuegt', ordner, id: ziel, bytes: daten.length });
  return { id: ziel };
}

const REGELN = () => join(ablageOrt(), '.regeln.json');
export const absenderSchluessel = (s) => String(s ?? '').toLowerCase().normalize('NFKC').replace(/\b(gmbh|ag|kg|og|e\.?\s?u\.?|ges\.?m\.?b\.?h\.?|co|inc|ltd|llc|se|mbh)\b\.?/g, '').replace(/[^\p{L}\p{N}@.]+/gu, ' ').trim();
export function regeln() { const r = lesbar(REGELN()); return r?.absender && typeof r.absender === 'object' ? r.absender : {}; }
function regelnSchreiben(a) { mkdirSync(ablageOrt(), { recursive: true }); schreiben(REGELN(), { absender: a }); }
export function regelLernen(posten, nach) {
  if (!posten || nach === KORB || posten.verdacht) return null;
  const info = lesbar(join(ablageOrt(), nach, 'ordner.json')); if (info?.art === 'betrug' || info?.art === 'akte') return null;
  const name = text(posten.absender, 80), schluessel = [posten.absender_zeile, posten.absender].map(absenderSchluessel).filter((k) => k.length >= 3);
  if (!schluessel.length) return null;
  const a = regeln(); for (const k of schluessel) a[k] = { ordner: nach, name: name ?? k, zeit: new Date().toISOString() };
  regelnSchreiben(a); protokollieren({ wer: 'Bürohengst', was: 'gelernt', absender: name, ordner: nach });
  return name ?? schluessel[0];
}
export function regelWeg(schluessel) { const a = regeln(); const weg = Object.keys(a).filter((k) => k === schluessel || a[k].name === schluessel); for (const k of weg) delete a[k]; regelnSchreiben(a); return weg.length; }
export function ordnerFuer({ art, absender, absender_zeile, verdacht }) {
  const alle = allesLesen().ordner, da = (n) => alle.find((o) => o.name === n), mitArt = (a) => alle.filter((o) => !o.korb && o.art === a).sort((x, y) => x.name.localeCompare(y.name, 'de'))[0];
  if (verdacht || art === 'betrug') { const o = mitArt('betrug') ?? da('Verdächtig'); return o ? { ordner: o.name, grund: 'Verdacht: kommt in den roten Ordner' } : { ordner: ordnerNeu('Verdächtig', { art: 'betrug', wer: 'Bürohengst' }).id, grund: 'Verdacht: roten Ordner angelegt' }; }
  const r = regeln();
  for (const k of [absender_zeile, absender].map(absenderSchluessel).filter((x) => x.length >= 3)) if (r[k] && da(r[k].ordner) && !da(r[k].ordner).akte) return { ordner: r[k].ordner, grund: `wie zuletzt bei ${r[k].name}` };
  const o = mitArt(art); if (o) return { ordner: o.name, grund: `Art ${ARTEN[art] ?? art}` };
  const ueblich = UEBLICH.find(([, a]) => a === art)?.[0];
  if (ueblich && !da(ueblich)) return { ordner: ordnerNeu(ueblich, { art, wer: 'Bürohengst' }).id, grund: `Art ${ARTEN[art]}: Ordner angelegt` };
  if (ueblich) return { ordner: ueblich, grund: `Art ${ARTEN[art]}` };
  return { ordner: da('Sonstiges')?.name ?? ordnerNeu('Sonstiges', { art: 'sonstiges', wer: 'Bürohengst' }).id, grund: 'nichts Passendes: Sonstiges' };
}
export function loseDateien() {
  const w = ablageOrt(), aus = [];
  let namen; try { namen = readdirSync(w, { withFileTypes: true }); } catch { return []; }
  for (const e of namen) {
    if (!e.isDirectory() || !nameOk(e.name)) continue;
    let inhalt; try { inhalt = readdirSync(join(w, e.name), { withFileTypes: true }); } catch { continue; }
    for (const x of inhalt) {
      if (!x.isFile() || !nameOk(x.name) || !DATEIART(x.name)) continue;
      try { const st = statSync(join(w, e.name, x.name)); aus.push({ ordner: e.name, id: x.name, pfad: join(w, e.name, x.name), mtimeMs: st.mtimeMs, groesse: st.size }); } catch { }
    }
  }
  return aus.sort((a, b) => ((b.ordner === KORB) - (a.ordner === KORB)) || a.mtimeMs - b.mtimeMs);
}
export const sha256 = (pfad) => createHash('sha256').update(readFileSync(pfad)).digest('hex');
export function gleichesSchriftstueck(sha) {
  if (!sha) return null;
  const p = allesLesen().posten.find((x) => !x.lose && x.sha256 === sha);
  return p ? { ordner: p.ordner, id: p.id } : null;
}
const ordnerName = (t) => { const s = String(t ?? '').replace(/[\\/:"*?<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').replace(/^[.\s]+/, '').slice(0, 90); return (/[\ud800-\udbff]$/.test(s) ? s.slice(0, -1) : s).trim().replace(/[. ]+$/, '').replace(/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?=\.|$)/i, '_$1'); };
export function postenAblegen({ ordner, id, nach, felder, anhaenge = [], wer = 'Bürohengst', grund = null }) {
  const p = postenOrt(ordner, id); if (!p?.lose) throw fehler('Die Datei gibt es nicht mehr.', 404);
  const zielName = ordner === KORB ? nach : ordner, z = ordnerPfad(zielName); if (!z) throw fehler('Den Ordner gibt es nicht.', 404);
  const tagName = String(felder.eingang ?? '').slice(0, 10), stamm = ordnerName(`${istDatum(tagName) ? `${tagName} ` : ''}${felder.titel ?? id}`) || 'Schriftstück';
  const name = frei(z, stamm), d = join(z, name);
  mkdirSync(d); renameSync(p.pfad, join(d, id));
  const gespeichert = [];
  for (const a of anhaenge) { try { const n = frei(d, String(a.name).toLowerCase() === 'posten.json' ? `Anhang ${a.name}` : a.name); writeFileSync(join(d, n), a.daten, { flag: 'wx' }); gespeichert.push(n); } catch { } }
  const datei = felder.dateiVorne && gespeichert.includes(felder.dateiVorne) ? felder.dateiVorne : id;
  const { dateiVorne, ...rest } = felder;
  const was = ordner === zielName ? `gelesen, bleibt in „${zielName}“` : `gelesen und nach „${zielName}“ gelegt${grund ? ` (${grund})` : ''}`;
  schreiben(join(d, 'posten.json'), { ...rest, datei, original: id, anhaenge: gespeichert, protokoll: [{ zeit: new Date().toISOString(), wer, was }] });
  protokollieren({ wer, was: 'abgelegt', von: ordner, nach: zielName, id, neu: name, grund });
  return { ordner: zielName, id: name };
}
export function hinweisAblegen({ titel, braucht, worum = null, quelle = 'mail', konto = null, wer = 'Bürohengst' }) {
  const korb = join(ablageOrt(), KORB); mkdirSync(korb, { recursive: true });
  const k = ordnerPfad(KORB); if (!k) throw fehler('Der Eingangskorb ist nicht erreichbar.', 409);
  const name = frei(k, ordnerName(`${heuteLokal()} ${titel}`) || 'Hinweis'), d = join(k, name); mkdirSync(d);
  schreiben(join(d, 'posten.json'), { titel: String(titel).slice(0, 160), art: 'sonstiges', quelle, konto, eingang: lokalZeit(Date.now()), worum, stand: 'neu', braucht: String(braucht).slice(0, 200),
    betraege: [], fristen: [], termine: [], datei: null, anhaenge: [], protokoll: [{ zeit: new Date().toISOString(), wer, was: 'Hinweis angelegt' }] });
  protokollieren({ wer, was: 'hinweis', ordner: KORB, id: name });
  return { ordner: KORB, id: name };
}
export function postenNeuSchreiben({ ordner, id, nach, felder, wer = 'Bürohengst', grund = null }) {
  const p = postenOrt(ordner, id); if (!p || p.lose) throw fehler('Das Schriftstück gibt es nicht mehr.', 404);
  const d = join(p.pfad, 'posten.json'), alt = lesbar(d) ?? {};
  const { dateiVorne, ...rest } = felder;
  const nutzerVerdacht = alt.verdachtNutzer ? { verdacht: alt.verdacht ?? null } : {};
  schreiben(d, { ...alt, ...rest, ...nutzerVerdacht, doppelt: alt.doppelt ?? rest.doppelt ?? null, stand: alt.stand && alt.stand !== 'neu' ? alt.stand : rest.stand, datei: alt.datei, original: alt.original ?? alt.datei, anhaenge: alt.anhaenge ?? [],
    protokoll: [...liste(alt.protokoll, 1000), { zeit: new Date().toISOString(), wer, was: 'neu gelesen' }].slice(-100) });
  protokollieren({ wer, was: 'neu-gelesen', ordner, id });
  return ordner === KORB && nach && nach !== KORB ? verschieben(ordner, id, nach, wer) : { ordner, id };
}
export function postenOriginal(ordner, id) {
  const p = postenOrt(ordner, id); if (!p) return null; if (p.lose) return p.pfad;
  const r = lesbar(join(p.pfad, 'posten.json')), n = [r?.original, r?.datei].find((x) => nameOk(x) && existsSync(join(p.pfad, x)));
  return n ? join(p.pfad, n) : null;
}
export function verdachtSetzen(ordner, id, verdacht, wer = 'Nutzer') {
  const p = postenOrt(ordner, id); if (!p || p.lose) throw fehler('Das Schriftstück gibt es nicht mehr.', 404);
  const d = join(p.pfad, 'posten.json'), r = lesbar(d); if (!r) throw fehler('posten.json ist nicht lesbar.', 409);
  r.verdacht = verdacht ? text(verdacht, 200) : null;
  r.verdachtNutzer = verdacht ? 'gesetzt' : 'aufgehoben';
  r.protokoll = [...liste(r.protokoll, 1000), { zeit: new Date().toISOString(), wer, was: verdacht ? 'Verdacht gesetzt' : 'Verdacht aufgehoben' }].slice(-100);
  schreiben(d, r); protokollieren({ wer, was: verdacht ? 'verdacht' : 'kein-verdacht', ordner, id });
  return { verdacht: r.verdacht };
}


const eingangMax = () => Number(process.env.ENGINE_EINGANG_MAX) > 0 ? Number(process.env.ENGINE_EINGANG_MAX) : GROESSTE_DATEI;
const ENDUNG_NACH_TYP = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/heic': '.heic', 'image/heif': '.heif', 'image/webp': '.webp', 'image/tiff': '.tif',
  'message/rfc822': '.eml', 'text/plain': '.txt' };
const mit = (b, bytes, ab = 0) => b.length >= ab + bytes.length && bytes.every((x, i) => b[ab + i] === x);
const SIGNATUR = {
  '.pdf': (b) => b.subarray(0, 1024).includes('%PDF-'), '.png': (b) => mit(b, [0x89, 0x50, 0x4e, 0x47]), '.jpg': (b) => mit(b, [0xff, 0xd8, 0xff]), '.jpeg': (b) => mit(b, [0xff, 0xd8, 0xff]),
  '.gif': (b) => mit(b, [0x47, 0x49, 0x46, 0x38]), '.bmp': (b) => mit(b, [0x42, 0x4d]), '.tif': (b) => mit(b, [0x49, 0x49, 0x2a, 0x00]) || mit(b, [0x4d, 0x4d, 0x00, 0x2a]),
  '.webp': (b) => mit(b, [0x52, 0x49, 0x46, 0x46]) && mit(b, [0x57, 0x45, 0x42, 0x50], 8), '.heic': (b) => mit(b, [0x66, 0x74, 0x79, 0x70], 4), '.heif': (b) => mit(b, [0x66, 0x74, 0x79, 0x70], 4),
  '.docx': (b) => mit(b, [0x50, 0x4b, 0x03, 0x04]), '.odt': (b) => mit(b, [0x50, 0x4b, 0x03, 0x04]), '.rtf': (b) => b.subarray(0, 16).includes('{\\rtf'),
  '.doc': (b) => mit(b, [0xd0, 0xcf, 0x11, 0xe0]) || b.subarray(0, 16).includes('{\\rtf') || mit(b, [0x50, 0x4b, 0x03, 0x04]) };
SIGNATUR['.tiff'] = SIGNATUR['.tif'];
const ALS_TEXT = new Set(['.txt', '.md', '.csv', '.eml', '.html', '.htm']);
export function inhaltPasst(name, daten) {
  const e = extname(name).toLowerCase();
  if (SIGNATUR[e]) return !!SIGNATUR[e](daten);
  return ALS_TEXT.has(e) ? !daten.subarray(0, 4096).includes(0) : false;
}
export function eingangName(name, typ) {
  let n = basename(String(name ?? '').replace(/\\/g, '/')).replace(/[:\u0000-\u001f]/g, '-').replace(/^[.\s]+/, '').trim();
  const t = String(typ ?? '').split(';')[0].trim().toLowerCase();
  if (!n) n = `Eingang ${lokalZeit(Date.now()).replace('T', ' ').replace(':', '')}`;
  if (!DATEIART(n) && ENDUNG_NACH_TYP[t]) n += ENDUNG_NACH_TYP[t];
  if (n.length > 120) { const e = extname(n); n = `${n.slice(0, 120 - e.length)}${e}`; }
  return n.trim();
}
const gefaehrlich = (n) => GEFAEHRLICH.test(n) || n.split('.').slice(1, -1).some((z) => GEFAEHRLICH.test(`.${z}`));
let eingangNr = 0;
export function eingangAblegen({ name, typ = null, daten, wer = 'Eingang' }) {
  if (!Buffer.isBuffer(daten) || !daten.length) throw fehler('Die Datei ist leer.', 400);
  const max = eingangMax();
  if (daten.length > max) throw fehler(`Die Datei ist zu groß (höchstens ${Math.floor(max / 1e6)} MB).`, 413);
  const n = eingangName(name, typ);
  if (!nameOk(n)) throw fehler('Der Dateiname taugt nicht.', 400);
  if (gefaehrlich(n)) throw fehler('Programme und Skripte nimmt Bürohengst nie an.', 400);
  if (!DATEIART(n)) throw fehler('Diese Art Datei liest Bürohengst nicht. Es geht mit PDF, Bildern (JPG, PNG, HEIC), Mails (.eml), Word, Text und HTML.', 400);
  if (!inhaltPasst(n, daten)) throw fehler(`Der Inhalt passt nicht zur Endung „${extname(n)}“.`, 400);
  const sha = createHash('sha256').update(daten).digest('hex');
  let da = gleichesSchriftstueck(sha);
  if (!da) { const l = loseDateien().find((x) => x.groesse === daten.length && sha256(x.pfad) === sha); if (l) da = { ordner: l.ordner, id: l.id }; }
  if (da) { protokollieren({ wer, was: 'eingang-doppelt', ordner: da.ordner, id: da.id, bytes: daten.length }); return { ok: true, doppelt: true, ordner: da.ordner, id: da.id, sha256: sha }; }
  const korb = join(ablageOrt(), KORB);
  if (!existsSync(korb)) mkdirSync(korb, { recursive: true });
  const k = ordnerPfad(KORB); if (!k) throw fehler('Der Eingangskorb ist nicht erreichbar.', 409);
  const id = frei(k, n), zwischen = join(k, `.eingang-${process.pid}-${++eingangNr}.tmp`);
  try { writeFileSync(zwischen, daten, { flag: 'wx' }); renameSync(zwischen, join(k, id)); } catch (e) { try { unlinkSync(zwischen); } catch { } throw e; }
  protokollieren({ wer, was: 'eingang', ordner: KORB, id, bytes: daten.length });
  return { ok: true, doppelt: false, ordner: KORB, id, bytes: daten.length, sha256: sha };
}

const LAEUFT = new Map();
async function seiteBild(datei, breite) {
  const st = statSync(datei), h = createHash('sha1').update(`${datei}|${st.size}|${st.mtimeMs}|${breite}`).digest('hex').slice(0, 24), ordner = join(ablageOrt(), '.vorschau'), ziel = join(ordner, `${h}.png`);
  if (existsSync(ziel)) return { ziel, h };
  if (!pdftoppm()) throw fehler('PDF-Seiten brauchen pdftoppm (Poppler), es fehlt auf diesem Rechner', 503);
  if (!LAEUFT.has(h)) { mkdirSync(ordner, { recursive: true }); LAEUFT.set(h, laufen(pdftoppm(), ['-png', '-f', 1, '-l', 1, '-scale-to-x', breite, '-scale-to-y', -1, '-singlefile', datei, join(ordner, h)], { ms: 30000 }).finally(() => LAEUFT.delete(h))); }
  await LAEUFT.get(h);
  if (!existsSync(ziel)) throw fehler('Die erste Seite ließ sich nicht lesen.', 404);
  return { ziel, h };
}

const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
const roh = (req, max) => new Promise((ok, nein) => {
  const t = []; let n = 0;
  req.on('data', (d) => { n += d.length; if (n > max) { nein(fehler('Die Datei ist zu groß.', 413)); req.destroy(); } else t.push(d); });
  req.on('end', () => ok(Buffer.concat(t))); req.on('error', nein);
});
const jsonVon = async (req) => { try { return JSON.parse((await roh(req, 65536)).toString('utf8') || '{}'); } catch (e) { throw e.code ? e : fehler('kein JSON', 400); } };
export async function postApi(req, res, url, { eigeneSeite, vonHier }) {
  const was = url.pathname.slice('/api/app/post'.length).replace(/^\//, ''), q = url.searchParams;
  try {
    if (was === 'akten' || was.startsWith('akten/')) return await aktenApi(req, res, was.slice(5).replace(/^\//, ''), q, { eigeneSeite, json, jsonVon });
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (was === '') return json(res, q.has('zahl') ? zahlen() : ablageLesen());
      if (was === 'posten') { const p = postenEinzeln(q.get('ordner'), q.get('id')); return p ? json(res, p) : json(res, { fehler: 'nicht gefunden' }, 404); }
      if (was === 'suche' || was === 'suchen-gesichert') return json(res, sucheApi(q, was));
      if (was === 'seite') {
        const d = postenDatei(q.get('ordner'), q.get('id')); if (!d || DATEIART(d) !== 'pdf') return json(res, { fehler: 'nicht gefunden' }, 404);
        const { ziel, h } = await seiteBild(d, Math.max(120, Math.min(1600, Math.floor(+q.get('breite') || 800)))), etag = `"${h}"`;
        if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache', ETag: etag }); return pipeline(createReadStream(ziel), res, () => {});
      }
      return json(res, { fehler: 'unbekannt' }, 404);
    }
    if (req.method !== 'POST') return json(res, { fehler: 'Nur GET oder POST' }, 405);
    if (was === 'hinzufuegen') { if (!vonHier(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403); return json(res, dateiAblegen(q.get('ordner'), q.get('name'), await roh(req, GROESSTE_DATEI))); }
    if (was === 'eingang') {
      if (!vonHier(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
      if (Number(req.headers['content-length']) > eingangMax()) { res.setHeader('Connection', 'close'); return json(res, { fehler: `Die Datei ist zu groß (höchstens ${Math.floor(eingangMax() / 1e6)} MB).` }, 413); }
      const kopf = req.headers['x-dateiname'], vomKopf = typeof kopf === 'string' ? (/%[0-9a-f]{2}/i.test(kopf) ? (() => { try { return decodeURIComponent(kopf); } catch { return kopf; } })() : Buffer.from(kopf, 'latin1').toString('utf8')) : null;
      return json(res, eingangAblegen({ name: q.get('name') ?? vomKopf, typ: req.headers['content-type'], daten: await roh(req, eingangMax()) }));
    }
    if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
    const o = await jsonVon(req);
    if (was === 'suchen-gesichert') return json(res, o.weg ? gesichertWeg(String(o.weg)) : gesichertAblegen(o));
    if (was === 'ordner') return json(res, ordnerNeu(o.name));
    if (was === 'uebliche') return json(res, { angelegt: ueblicheAnlegen() });
    if (was === 'verschieben') return json(res, verschieben(o.ordner, o.id, o.nach));
    if (was === 'stand') return json(res, standSetzen(o.ordner, o.id, o.stand));
    if (was === 'verdacht') return json(res, verdachtSetzen(o.ordner, o.id, o.verdacht ?? null));
    if (was === 'oeffnen' || was === 'finder') {
      const pfad = o.id ? (was === 'oeffnen' ? postenDatei(o.ordner, o.id) ?? postenOrt(o.ordner, o.id)?.pfad : postenOrt(o.ordner, o.id)?.pfad) : ordnerPfad(o.ordner);
      if (!pfad) return json(res, { fehler: 'nicht gefunden' }, 404);
      const r = was === 'oeffnen' ? oeffnen(pfad) : zeigen(pfad); return json(res, { ok: true, art: r.art ?? null });
    }
    return json(res, { fehler: 'unbekannt' }, 404);
  } catch (e) { return json(res, { fehler: e.message }, e.code && Number.isInteger(e.code) ? e.code : 500); }
}
export { protokollieren, schreiben as jsonSchreiben, lesbar as jsonLesen, ordnerPfad, postenOrt, eintragen };
