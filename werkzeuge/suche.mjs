import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allesLesen, ablageOrt, beiAenderung, heute as heuteTag } from './post.mjs';
import { istDatum, plusTage } from '../public/post-zeit.js';
import { NACH, VOR, falten, markenIn, stamm, staemmeVon, woerter, wortMuster } from '../public/suche-text.js';

const MAX_ALTER_MS = 10000, GRENZE = 200, MAX_STELLEN = 20;
export { falten, stamm };
export const GRUPPEN = { rechnung: 'Rechnungen', behoerde: 'Behörden', versicherung: 'Versicherungen', bank: 'Bank', vertrag: 'Verträge', termin: 'Termine', arbeit: 'Arbeit',
  bestellung: 'Bestellungen', privat: 'Privat', werbung: 'Werbung', betrug: 'Verdächtig', sonstiges: 'Sonstiges' };
const ARTNAME = { rechnung: 'Rechnung', behoerde: 'Behörde', versicherung: 'Versicherung', bank: 'Bank', vertrag: 'Vertrag', termin: 'Termin', arbeit: 'Arbeit', bestellung: 'Bestellung',
  privat: 'Privat', werbung: 'Werbung', betrug: 'Verdächtig', sonstiges: 'Sonstiges' };
const ZAEHLT = ['rechnung', 'bezahlt', 'abbuchung'];
const RUHIG = ['erledigt', 'abgelegt'];

const cent = (s) => {
  const m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(String(s).trim()); if (!m) return null;
  return Number(m[1].replace(/\./g, '')) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0);
};
const euroText = (c) => `${String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+$)/g, '.')},${String(c % 100).padStart(2, '0')} €`;
const datumText = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

const ARTWOERTER = [['rechnung', 'rechnung'], ['mahnung', 'rechnung'], ['vertrag', 'vertrag'], ['abo', 'vertrag'], ['abos', 'vertrag'], ['behord', 'behoerde'], ['versicherung', 'versicherung'], ['polizze', 'versicherung'],
  ['kontoauszug', 'bank'], ['bank', 'bank'], ['termin', 'termin'], ['bestellung', 'bestellung'], ['werbung', 'werbung'], ['verdacht', 'betrug'], ['betrug', 'betrug']];
const NUR_GANZ = new Set(['abo', 'abos', 'bank']);
const STOPP = new Set('der die das den dem des ein eine einen einem und oder mit aus im in am an zu zum zur alle aller alles zeige zeig mir suche suchen finde such mich bitte hat haben ist sind gibt wo wann was welche welcher meine meinen mein von vom bei fur'.split(' '));
const ENDE_ABSENDER = new Set('und oder mit aus im in am an zu zum zur uber unter ab bis seit fallig'.split(' '));
const MONATE = ['januar', 'februar', 'marz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
const monatNr = (w) => { const f = falten(w); return f === 'janner' ? 1 : MONATE.indexOf(f) + 1; };
const monatsende = (j, m) => new Date(Date.UTC(j, m, 0)).getUTCDate();
const pad = (n) => String(n).padStart(2, '0');
const wochentagNr = (iso) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
const woche = (h, plus = 0) => { const a = plusTage(h, -wochentagNr(h) + 7 * plus); return [a, plusTage(a, 6)]; };
const monat = (h, plus = 0) => { let j = +h.slice(0, 4), m = +h.slice(5, 7) + plus; while (m < 1) { m += 12; j--; } while (m > 12) { m -= 12; j++; } return [`${j}-${pad(m)}-01`, `${j}-${pad(m)}-${pad(monatsende(j, m))}`]; };
const jahr = (j) => [`${j}-01-01`, `${j}-12-31`];
export const leererFilter = () => ({ worte: [], ordner: null, art: [], absender: null, von: null, bis: null, faellig_von: null, faellig_bis: null, betrag_min: null, betrag_max: null });
const rx = (quelle, f = 'iu') => new RegExp(quelle, f);

export function satzLesen(satz, { heute = heuteTag(), ordner = [] } = {}) {
  const f = leererFilter(); let rest = ` ${String(satz ?? '').replace(/\s+/g, ' ')} `;
  const weg = (m) => { rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`; };
  const finde = (re) => { const m = re.exec(rest); if (m) weg(m); return m; };
  for (;;) {
    const m = rx(`${VOR}(über|mehr als|größer als|mindestens|ab|unter|weniger als|höchstens|bis)\\s+(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:,\\d{1,2})?)\\s*(€|euro|eur)?${NACH}`).exec(rest); if (!m) break;
    const w = falten(m[1]), c = cent(m[2]), mitWaehrung = !!m[3], jahrlich = /^(19|20)\d{2}$/.test(m[2]);
    if (c === null || ((w === 'ab' || w === 'bis') && !mitWaehrung) || (jahrlich && !mitWaehrung)) { rest = `${rest.slice(0, m.index)}${m[1]}\u0001${rest.slice(m.index + m[1].length)}`; continue; }
    weg(m);
    if (['uber', 'mehr als', 'großer als'].includes(w)) f.betrag_min = c + 1; else if (['ab', 'mindestens'].includes(w)) f.betrag_min = c; else if (['unter', 'weniger als'].includes(w)) f.betrag_max = c - 1; else f.betrag_max = c;
  }
  rest = rest.replace(/\u0001/g, '');
  if (finde(rx(`${VOR}überfällig(?:e[rnsm]?)?${NACH}`))) f.faellig_bis = plusTage(heute, -1);
  else if (rx(`${VOR}fällig(?:e[rnsm]?)?${NACH}`).test(rest)) {
    const zeit = [[/heute/, () => [heute, heute]], [/morgen/, () => [plusTage(heute, 1), plusTage(heute, 1)]], [/nächste[rn]?\s+woche/, () => woche(heute, 1)], [/diese[rn]?\s+woche/, () => woche(heute)],
      [/nächste[rn]?\s+monat/, () => monat(heute, 1)], [/diese[rn]?\s+monat/, () => monat(heute)], [/in\s+(\d{1,3})\s+tagen/, (m) => [heute, plusTage(heute, +m[1])]]];
    let da = false;
    for (const [re, fn] of zeit) { const m = rx(`${VOR}${re.source}${NACH}`).exec(rest); if (m) { [f.faellig_von, f.faellig_bis] = fn(m); weg(m); da = true; break; } }
    if (!da) { f.faellig_von = '1900-01-01'; f.faellig_bis = '2999-12-31'; }
    finde(rx(`${VOR}fällig(?:e[rnsm]?)?${NACH}`));
  }
  for (const o of [...ordner].sort((a, b) => b.length - a.length)) {
    const mo = rx(`${VOR}(?:in|im)\\s+(?:ordner\\s+)?${o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${NACH}`).exec(rest);
    if (mo) { weg(mo); f.ordner = o; break; }
  }
  let m;
  if ((m = finde(rx(`${VOR}(?:letztes|letzten|vorigen|vergangenes)\\s+jahr${NACH}`)))) [f.von, f.bis] = jahr(+heute.slice(0, 4) - 1);
  else if ((m = finde(rx(`${VOR}dieses\\s+jahr${NACH}`)))) [f.von, f.bis] = jahr(+heute.slice(0, 4));
  else if ((m = finde(rx(`${VOR}(?:letzten|vorigen|vergangenen)\\s+monat${NACH}`)))) [f.von, f.bis] = monat(heute, -1);
  else if ((m = finde(rx(`${VOR}diesen\\s+monat${NACH}`)))) [f.von, f.bis] = monat(heute);
  else if ((m = finde(rx(`${VOR}(?:letzte|letzter|vorige)\\s+woche${NACH}`)))) [f.von, f.bis] = woche(heute, -1);
  else if ((m = finde(rx(`${VOR}diese[rn]?\\s+woche${NACH}`)))) [f.von, f.bis] = woche(heute);
  else {
    const mm = rx(`${VOR}(?:(?:im|vom|von|aus|in|ab)\\s+)?(jänner|januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember)(?:\\s+(20\\d{2}))?${NACH}`).exec(rest);
    if (mm) {
      weg(mm); const n = monatNr(mm[1]); let j = mm[2] ? +mm[2] : +heute.slice(0, 4);
      if (!mm[2] && `${j}-${pad(n)}-01` > heute) j--;
      f.von = `${j}-${pad(n)}-01`; f.bis = `${j}-${pad(n)}-${pad(monatsende(j, n))}`;
    } else if ((m = finde(rx(`${VOR}(?:(?:aus|im|in|von|für|vom)\\s+)?(20\\d{2})${NACH}`)))) [f.von, f.bis] = jahr(+m[1]);
  }
  const rest2 = []; const arten = new Set();
  for (const w of rest.split(/\s+/).filter(Boolean)) {
    const fw = woerter(w).join('');
    const hit = fw && ARTWOERTER.find(([k]) => (NUR_GANZ.has(k) ? fw === k : fw.startsWith(k)));
    if (hit) arten.add(hit[1]); else rest2.push(w);
  }
  f.art = [...arten]; rest = ` ${rest2.join(' ')} `;
  const ma = rx(`${VOR}(?:von|vom|bei)\\s+((?:der|dem|den)\\s+)?([^\\s].*?)\\s*$`).exec(rest);
  if (ma) {
    const t = ma[2].split(/\s+/), n = t.findIndex((x) => ENDE_ABSENDER.has(falten(x)));
    const ab = (n < 0 ? t : t.slice(0, n)).join(' ').trim();
    if (ab && !/^\d+$/.test(ab) && !monatNr(ab)) { f.absender = ab; rest = `${rest.slice(0, ma.index)} ${n < 0 ? '' : t.slice(n).join(' ')} `; }
  }
  f.worte = [...new Set(rest.split(/\s+/).filter(Boolean).map((w) => woerter(w).join(' ')).join(' ').split(' ').filter((w) => w.length >= 2 && !STOPP.has(w)))];
  return f;
}
export function filterPruefen(x) {
  const f = leererFilter(), o = x && typeof x === 'object' ? x : {};
  const t = (v, n = 80) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null), tag = (v) => (typeof v === 'string' && istDatum(v.slice(0, 10)) ? v.slice(0, 10) : null);
  const z = (v) => (Number.isSafeInteger(v) ? v : typeof v === 'string' && /^-?\d{1,12}$/.test(v) ? Number(v) : null);
  f.worte = (Array.isArray(o.worte) ? o.worte : []).map((w) => woerter(w).join(' ')).filter((w) => w.length >= 2).slice(0, 12);
  f.ordner = t(o.ordner); f.absender = t(o.absender); f.von = tag(o.von); f.bis = tag(o.bis); f.faellig_von = tag(o.faellig_von); f.faellig_bis = tag(o.faellig_bis);
  f.art = (Array.isArray(o.art) ? o.art : typeof o.art === 'string' ? o.art.split(',') : []).map((a) => String(a).trim()).filter((a) => ARTNAME[a]).slice(0, 12);
  f.betrag_min = z(o.betrag_min); f.betrag_max = z(o.betrag_max);
  return f;
}
export function chipsVon(f, heute = heuteTag()) {
  const c = [];
  if (f.art.length) c.push({ schluessel: ['art'], name: 'Art', wert: f.art.map((a) => ARTNAME[a]).join(', ') });
  if (f.absender) c.push({ schluessel: ['absender'], name: 'Absender', wert: f.absender });
  if (f.ordner) c.push({ schluessel: ['ordner'], name: 'Ordner', wert: f.ordner });
  if (f.von || f.bis) c.push({ schluessel: ['von', 'bis'], name: 'Zeitraum', wert: f.von && f.bis ? `${datumText(f.von)}–${datumText(f.bis)}` : f.von ? `ab ${datumText(f.von)}` : `bis ${datumText(f.bis)}` });
  if (f.faellig_von || f.faellig_bis) {
    const nur = f.faellig_von === '1900-01-01' && f.faellig_bis === '2999-12-31', ueber = !f.faellig_von && f.faellig_bis;
    c.push({ schluessel: ['faellig_von', 'faellig_bis'], name: 'Fällig', wert: nur ? 'mit Fälligkeit' : ueber ? `überfällig (bis ${datumText(f.faellig_bis)})` : f.faellig_von === f.faellig_bis ? datumText(f.faellig_von) : `${datumText(f.faellig_von)}–${datumText(f.faellig_bis)}` });
  }
  if (f.betrag_min != null || f.betrag_max != null) c.push({ schluessel: ['betrag_min', 'betrag_max'], name: 'Betrag', wert: f.betrag_min != null && f.betrag_max != null ? `${euroText(f.betrag_min)} bis ${euroText(f.betrag_max)}` : f.betrag_min != null ? `ab ${euroText(f.betrag_min)}` : `bis ${euroText(f.betrag_max)}` });
  return c;
}

let index = null, alt = true, hoerer = null;
function aufbauen() {
  if (!hoerer) hoerer = beiAenderung(() => { alt = true; });
  const a = allesLesen(), db = new DatabaseSync(':memory:'), posten = a.posten;
  db.exec("CREATE VIRTUAL TABLE fts USING fts5(titel, absender, zeile, worum, text, datei, tokenize = 'unicode61 remove_diacritics 2')");
  const ein = db.prepare('INSERT INTO fts(rowid, titel, absender, zeile, worum, text, datei) VALUES (?, ?, ?, ?, ?, ?, ?)');
  db.exec('BEGIN');
  posten.forEach((p, i) => ein.run(i + 1, p.titel ?? '', p.absender ?? '', p.absender_zeile ?? '', p.worum ?? '', p._text ?? '', p.datei ?? p.id));
  db.exec('COMMIT');
  const frisch = { db, posten, ordner: a.ordner.map((o) => o.name), heute: a.h, zeit: Date.now(), abfrage: db.prepare('SELECT rowid AS r, bm25(fts, 10, 6, 3, 4, 1, 3) AS rang FROM fts WHERE fts MATCH ?') };
  try { index?.db.close(); } catch { }
  index = frisch; alt = false; return frisch;
}
export function indexNeu() { alt = true; }
const indexDa = () => (!index || alt || Date.now() - index.zeit > MAX_ALTER_MS ? aufbauen() : index);
export const indexStand = () => ({ gebaut: !!index, posten: index?.posten.length ?? 0 });

function ausschnitt(t, re) {
  const marken = markenIn(t, re);
  if (!marken.length) return null;
  const B = 150; let s = 0, e = t.length;
  if (t.length > B) { s = Math.max(0, marken[0][0] - 50); e = Math.min(t.length, s + B); }
  const vor = s > 0 ? '… ' : '', nach = e < t.length ? ' …' : '', rein = marken.filter(([a, b]) => a >= s && b <= e).map(([a, b]) => [a - s + vor.length, b - s + vor.length]);
  if (!rein.length) { const [a, b] = marken[0]; rein.push([Math.max(0, a - s + vor.length), Math.min(e - s + vor.length + nach.length, b - s + vor.length)]); }
  return { ausschnitt: `${vor}${t.slice(s, e)}${nach}`, von: rein[0][0], bis: rein[0][1], marken: rein };
}
export function fundstellen(p, staemme) {
  if (!staemme.length) return [];
  const re = wortMuster(staemme), aus = [];
  for (const [feld, wert] of [['titel', p.titel], ['absender', p.absender], ['absender_zeile', p.absender_zeile], ['worum', p.worum], ['datei', p.datei]]) {
    const x = wert ? ausschnitt(String(wert), re) : null; if (x) aus.push({ feld, zeile: null, seite: null, ...x });
  }
  let seite = null, zeilen = String(p._text ?? '').split(/\r?\n/);
  if (/\f/.test(p._text ?? '')) seite = 1;
  for (let i = 0; i < zeilen.length && aus.length < MAX_STELLEN; i++) {
    let z = zeilen[i]; const sm = /^\s*\[Seite (\d+)\]\s*$/.exec(z); if (sm) { seite = +sm[1]; continue; }
    const teile = z.split('\f'); if (teile.length > 1) { z = teile[teile.length - 1]; seite = (seite ?? 1) + teile.length - 1; }
    const t = z.trim(); if (!t) continue;
    const x = ausschnitt(t, re); if (x) aus.push({ feld: 'text', zeile: i + 1, seite, ...x });
  }
  return aus;
}

const faelligkeiten = (p) => (p.verdacht || p.doppelt || RUHIG.includes(p.stand) ? [] : [...p.betraege.filter((b) => b.faellig && !b.monatlich).map((b) => b.faellig), ...p.fristen.map((x) => x.datum)]);
const tagVon = (p) => p.datum ?? String(p.eingang ?? '').slice(0, 10);
function passt(p, f, ordnerFalten, absenderFalten) {
  if (ordnerFalten && falten(p.ordner) !== ordnerFalten) return false;
  if (f.art.length && !f.art.includes(p.art)) return false;
  if (absenderFalten && !falten(`${p.absender ?? ''} ${p.absender_zeile ?? ''}`).includes(absenderFalten)) return false;
  if (f.von || f.bis) { const t = tagVon(p); if (!istDatum(t) || (f.von && t < f.von) || (f.bis && t > f.bis)) return false; }
  if (f.faellig_von || f.faellig_bis) { if (!faelligkeiten(p).some((t) => (!f.faellig_von || t >= f.faellig_von) && (!f.faellig_bis || t <= f.faellig_bis))) return false; }
  if (f.betrag_min != null || f.betrag_max != null) {
    if (!p.betraege.some((b) => b.waehrung === 'EUR' && (f.betrag_min == null || Math.round(b.betrag * 100) >= f.betrag_min) && (f.betrag_max == null || Math.round(b.betrag * 100) <= f.betrag_max))) return false;
  }
  return true;
}
const leer = (f) => !f.worte.length && !f.ordner && !f.art.length && !f.absender && !f.von && !f.bis && !f.faellig_von && !f.faellig_bis && f.betrag_min == null && f.betrag_max == null;
const betragCent = (p) => p.betraege.filter((b) => ZAEHLT.includes(b.art) && b.waehrung === 'EUR').reduce((s, b) => s + Math.round(b.betrag * 100), 0);

export function suchenSatz(q, opt = {}) {
  const ix = indexDa(), heute = heuteTag();
  const f = opt.roh ? { ...leererFilter(), worte: [...new Set(woerter(q).filter((w) => w.length >= 2))] } : satzLesen(q, { heute, ordner: ix.ordner });
  const e = filterPruefen(opt.filter);
  for (const k of Object.keys(f)) { if (k === 'worte') continue; if (k === 'art' ? e.art.length : e[k] != null) f[k] = e[k]; }
  const grenze = Math.max(1, Math.min(GRENZE, Math.floor(opt.grenze) || GRENZE)), antwort = { q: String(q ?? ''), heute, filter: f, chips: chipsVon(f, heute) };
  if (leer(f)) return { ...antwort, anzahl: 0, abgeschnitten: false, gruppen: [], summe: { cent: 0, anzahl: 0, ohne: { verdaechtig: 0, doppelt: 0, fremde_waehrung: 0 } }, treffer: [] };
  const staemme = staemmeVon(f.worte);
  let rang = null, kandidaten = ix.posten.map((p, i) => [p, i + 1]);
  if (staemme.length) {
    const treffer = new Map(); for (const r of ix.abfrage.all(staemme.map((s) => `"${s}"*`).join(' AND '))) treffer.set(r.r, r.rang);
    rang = treffer; kandidaten = kandidaten.filter(([, nr]) => treffer.has(nr));
  }
  const ordnerF = f.ordner ? falten(f.ordner) : null, absenderF = f.absender ? falten(f.absender) : null;
  const gefunden = kandidaten.filter(([p]) => passt(p, f, ordnerF, absenderF));
  gefunden.sort(([a, na], [b, nb]) => (rang ? rang.get(na) - rang.get(nb) : 0) || tagVon(b).localeCompare(tagVon(a)) || b.eingang.localeCompare(a.eingang) || a.id.localeCompare(b.id, 'de'));
  const passtText = (p) => [f.art.length && `Art ${ARTNAME[p.art] ?? ''}`, f.absender && `Absender ${p.absender ?? f.absender}`, (f.von || f.bis) && `Datum ${datumText(tagVon(p))}`, f.ordner && `Ordner ${p.ordner}`].filter(Boolean);
  const gruppen = new Map(), summe = { cent: 0, anzahl: 0, ohne: { verdaechtig: 0, doppelt: 0, fremde_waehrung: 0 } };
  const alle = gefunden.map(([p, nr]) => {
    const verd = !!p.verdacht || p.art === 'betrug', c = verd || p.doppelt ? 0 : betragCent(p);
    if (verd) summe.ohne.verdaechtig++; else if (p.doppelt) summe.ohne.doppelt++;
    else { if (p.betraege.some((b) => b.waehrung !== 'EUR')) summe.ohne.fremde_waehrung++; if (c) { summe.cent += c; summe.anzahl++; } }
    const g = gruppen.get(p.art ?? '') ?? { art: p.art ?? null, name: GRUPPEN[p.art] ?? 'Ohne Art', anzahl: 0, cent: 0, mit: 0 };
    g.anzahl++; if (c) { g.cent += c; g.mit++; } gruppen.set(p.art ?? '', g);
    return { ordner: p.ordner, id: p.id, titel: p.titel, absender: p.absender, art: p.art, art_name: ARTNAME[p.art] ?? null, quelle: p.quelle, eingang: p.eingang, datum: p.datum, stand: p.stand, lose: p.lose,
      verdaechtig: verd, doppelt: !!p.doppelt, cent: c || null, rang: rang ? rang.get(nr) : null, passt: passtText(p), _p: p };
  });
  const treffer = alle.slice(0, grenze).map(({ _p, ...t }) => ({ ...t, fundstellen: fundstellen(_p, staemme) }));
  return { ...antwort, anzahl: alle.length, abgeschnitten: alle.length > grenze,
    gruppen: [...gruppen.values()].map(({ mit, cent: c, ...g }) => ({ ...g, cent: mit ? c : null })).sort((a, b) => b.anzahl - a.anzahl || a.name.localeCompare(b.name, 'de')), summe, treffer };
}

const DATEI = () => join(ablageOrt(), '.suchen.json');
function gesichertLesen() { try { const o = JSON.parse(readFileSync(DATEI(), 'utf8')); return Array.isArray(o?.suchen) ? o.suchen.filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string') : []; } catch { return []; } }
function gesichertSchreiben(liste) { mkdirSync(ablageOrt(), { recursive: true }); const t = `${DATEI()}.neu-${process.pid}`; writeFileSync(t, `${JSON.stringify({ suchen: liste }, null, 2)}\n`); renameSync(t, DATEI()); }
const fehler = (text, code) => Object.assign(new Error(text), { code });
export function gesichertListe() {
  return gesichertLesen().map((s) => {
    const r = suchenSatz(s.q ?? '', s.satz ? { grenze: 1 } : { roh: true, filter: s.filter, grenze: 1 });
    return { id: s.id, name: s.name, q: s.q ?? '', satz: !!s.satz, filter: s.filter ?? null, anzahl: r.anzahl, zeit: s.zeit ?? null };
  });
}
export function gesichertAblegen({ name, q, filter, satz }) {
  const n = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!n || n.length > 60 || /[\u0000-\u001f]/.test(n)) throw fehler('Der Name darf nicht leer und nicht länger als 60 Zeichen sein.', 400);
  const f = filterPruefen(filter), kurz = String(q ?? '').slice(0, 300);
  if (leer(f) && !kurz.trim()) throw fehler('Es gibt nichts zu sichern: die Suche ist leer.', 400);
  const liste = gesichertLesen(), alt = liste.find((s) => falten(s.name) === falten(n)), id = alt?.id ?? `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const neu = { id, name: n, q: kurz, satz: !!satz, filter: f, zeit: new Date().toISOString() };
  gesichertSchreiben(alt ? liste.map((s) => (s.id === id ? neu : s)) : [...liste, neu]);
  return { id, name: n, ueberschrieben: !!alt };
}
export function gesichertWeg(id) {
  const liste = gesichertLesen(); if (!liste.some((s) => s.id === id)) throw fehler('Die gesicherte Suche gibt es nicht mehr.', 404);
  gesichertSchreiben(liste.filter((s) => s.id !== id)); return { weg: id };
}
export const gesichertDa = () => existsSync(DATEI());

export function sucheApi(q, was) {
  if (was === 'suche') {
    const filter = {}; for (const k of ['ordner', 'art', 'absender', 'von', 'bis', 'faellig_von', 'faellig_bis', 'betrag_min', 'betrag_max']) if (q.get(k)) filter[k] = q.get(k);
    return suchenSatz(q.get('q') ?? '', { roh: q.get('roh') === '1', filter, grenze: +q.get('grenze') || undefined });
  }
  if (was === 'suchen-gesichert') return { suchen: gesichertListe() };
  return null;
}
