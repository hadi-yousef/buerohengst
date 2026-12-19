import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync, watch, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { DATEN, WURZEL } from './stand.mjs';
import * as P from './post.mjs';
import { kuerzen, lesen } from './lesen.mjs';
import { befehlAnKi, postBearbeiten } from './sachbearbeitung.mjs';
import { chat, entladen as modellEntladen, modellEinstellung, modellZustand } from './modell.mjs';
import { heuteLokal } from '../public/post-zeit.js';
import { kontoVergessen, kontoVon, quellenStarten } from './quellen.mjs';

const AUSGABE = () => process.env.ENGINE_BUEROHENGST_ORDNER || join(DATEN, 'ausgabe', 'buerohengst');
const EINSTELLUNG = () => join(AUSGABE(), 'einstellung.json');
const PRUEFEN_MS = 15_000, RUHT_MS = 3000, PAUSE_MS = 120_000, VERSUCHE = 3;
const BELEGWAS = { bezahlt: 'Bezahlt', gutschrift: 'Gutschrift', abbuchung: 'Abbuchung', laufend: 'Laufender Preis' };
const FRISTGRUND = { einspruch: 'Einspruch oder Beschwerde', kuendigung: 'Kündigung', abgabe: 'Unterlagen abgeben', sonstiges: 'Frist' };

export function einstellung() { try { return { selbst: true, ...JSON.parse(readFileSync(EINSTELLUNG(), 'utf8')) }; } catch { return { selbst: true }; } }
export function einstellen(o = {}) {
  const e = { ...einstellung() }; if (typeof o.selbst === 'boolean') e.selbst = o.selbst;
  mkdirSync(AUSGABE(), { recursive: true }); const t = `${EINSTELLUNG()}.neu`; writeFileSync(t, JSON.stringify(e, null, 2)); renameSync(t, EINSTELLUNG());
  if (e.selbst) anstossen(500);
  return e;
}

const Z = { laeuft: false, aktuell: null, warteschlange: 0, auftraege: [], letzte: [], heute: { tag: null, zahl: 0, sek: 0 }, fehler: null, pauseBis: 0, versuche: new Map() };
const protokoll = (o) => { try { mkdirSync(AUSGABE(), { recursive: true }); appendFileSync(join(AUSGABE(), 'lauf.jsonl'), `${JSON.stringify({ zeit: new Date().toISOString(), ...o })}\n`); } catch { } };
export function buerohengstZustand() {
  const h = heuteLokal(); if (Z.heute.tag !== h) Z.heute = { tag: h, zahl: 0, sek: 0 };
  let regeln = 0; try { regeln = new Set(Object.values(P.regeln()).map((r) => `${r.name}|${r.ordner}`)).size; } catch { }
  return { gestartet, selbst: einstellung().selbst, laeuft: Z.laeuft, aktuell: Z.aktuell, warteschlange: Z.warteschlange + Z.auftraege.length, heute: Z.heute, letzte: Z.letzte,
    fehler: Z.fehler, pauseBis: Z.pauseBis > Date.now() ? new Date(Z.pauseBis).toISOString() : null, modell: modellZustand(), regeln };
}
export const arbeitet = () => (Z.laeuft && Z.aktuell ? [`Bürohengst liest „${Z.aktuell.id}“`] : []);

let gestartet = false, anstossUhr = null, waechter = null;
const echteEngine = () => resolve(process.env.ENGINE_AGENT_ORDNER || join(DATEN, 'ausgabe', 'agent')) === resolve(DATEN, 'ausgabe', 'agent');
export function buerohengstStarten() {
  const an = process.env.ENGINE_BUEROHENGST === 'an' || (!process.env.ENGINE_ABLAGE_ORDNER && echteEngine() && process.env.ENGINE_BUEROHENGST !== 'aus');
  if (gestartet || !an || process.env.ENGINE_OHNE_NETZ === '1') return; gestartet = true;
  quellenStarten();
  P.beiAenderung(() => tabellenSpaeter());
  setInterval(() => { beobachten(); anstossen(); }, PRUEFEN_MS).unref();
  beobachten(); anstossen(2000);
}
function beobachten() {
  if (waechter) return;
  const egal = (name) => !name || String(name).split(/[\\/]/).some((t) => t.startsWith('.')) || String(name) === 'Tabellen.xlsx';
  try { waechter = watch(P.ablageOrt(), { recursive: true }, (_, name) => { if (!egal(name)) anstossen(RUHT_MS + 500); }); waechter.on('error', () => { waechter?.close(); waechter = null; }); } catch { waechter = null; }
}
function anstossen(ms = 0) { clearTimeout(anstossUhr); anstossUhr = setTimeout(() => { arbeiten().catch((e) => { Z.fehler = e.message; }); }, ms); anstossUhr.unref?.(); }

const bereit = (f) => {
  if (Date.now() - f.mtimeMs < RUHT_MS) return false;
  const v = Z.versuche.get(`${f.ordner}/${f.id}`); return !v || (v.zahl < VERSUCHE && Date.now() - v.zeit > PAUSE_MS);
};
async function arbeiten({ immer = false } = {}) {
  if (Z.laeuft) return;
  Z.laeuft = true;
  try {
    for (;;) {
      if (Z.pauseBis > Date.now() && !immer) break;
      const auftrag = Z.auftraege.shift();
      const offen = auftrag ? [] : (immer || einstellung().selbst ? P.loseDateien().filter(bereit) : []);
      Z.warteschlange = Math.max(0, offen.length - 1);
      const f = auftrag ?? offen[0]; if (!f) break;
      try { await (auftrag ? neuLesen(f) : einenLesen(f)); Z.fehler = null; }
      catch (e) {
        if (e.modell) { Z.fehler = e.message; Z.pauseBis = Date.now() + PAUSE_MS; protokoll({ was: 'fehler-modell', fehler: e.message }); if (auftrag) Z.auftraege.unshift(auftrag); break; }
        const k = `${f.ordner}/${f.id}`, v = { zahl: (Z.versuche.get(k)?.zahl ?? 0) + 1, zeit: Date.now() }; Z.versuche.set(k, v);
        Z.fehler = `„${f.id}“: ${e.message}`; protokoll({ was: 'fehler', ordner: f.ordner, fehler: e.message, versuch: v.zahl });
        if (!auftrag && v.zahl >= VERSUCHE) try { P.postenAblegen({ ordner: f.ordner, id: f.id, nach: f.ordner, felder: { titel: f.id.slice(0, f.id.length - extname(f.id).length), quelle: 'datei', eingang: eingangVon(f), stand: 'neu', braucht: `Bürohengst konnte das nicht lesen: ${e.message}`, betraege: [], fristen: [], termine: [] } }); } catch { }
      }
      immer = false;
    }
  } finally { Z.laeuft = false; Z.aktuell = null; Z.warteschlange = 0; }
}
export function jetztLesen({ ordner, id } = {}) {
  if (ordner && id) { if (!P.postenOriginal(ordner, id)) throw Object.assign(new Error('Das Schriftstück gibt es nicht mehr.'), { code: 404 }); Z.auftraege.push({ ordner, id, neu: true }); }
  Z.pauseBis = 0; Z.versuche.clear();
  if (!Z.laeuft) setImmediate(() => arbeiten({ immer: true }).catch((e) => { Z.fehler = e.message; }));
  return { ok: true, warteschlange: Z.auftraege.length + P.loseDateien().length };
}

const eingangVon = (f) => P.zeitAusName(f.id, f.mtimeMs) ?? lokal(new Date(f.mtimeMs));
const lokal = (d) => `${heuteLokal(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
async function verstehen(text, jetzt) {
  try { return await postBearbeiten(text, { chat, jetzt }); } catch (e) { throw Object.assign(new Error(e.message), { modell: true }); }
}
function felderAus({ inhalt, e, f, sha, doppelt, sek, grund, ordnerGrund }) {
  const ein = e?.einordnung ?? null, m = inhalt.mail ?? null, stamm = f.id.slice(0, f.id.length - extname(f.id).length);
  const art = ein?.art ?? 'sonstiges', codeVerdacht = befehlAnKi(inhalt.text) ?? inhalt.verdaechtig?.[0] ?? null;
  const verdacht = codeVerdacht ?? (art === 'betrug' ? `Bürohengst hält das für Betrug${ein?.kurz ? `: ${ein.kurz}` : ''}. Nichts anklicken, nichts zahlen.` : null);
  const betraege = [...(e?.rechnungen ?? []).map((r) => ({ was: 'Rechnungsbetrag', art: 'rechnung', betrag: r.betrag, waehrung: r.waehrung, faellig: r.faellig, iban: r.iban, zweck: r.zweck, stelle: r.stelle })),
    ...(e?.belege ?? []).map((b) => ({ was: BELEGWAS[b.art], art: b.art, betrag: b.betrag, waehrung: b.waehrung, datum: b.datum, rhythmus: b.rhythmus, stelle: b.stelle }))];
  const fristen = (e?.fristen ?? []).map((x) => ({ was: x.was, datum: x.datum, grundlage: FRISTGRUND[x.art] ?? 'Frist', stelle: x.stelle }));
  const termine = (e?.termine ?? []).map((x) => ({ was: x.was, datum: x.datum, uhr: x.uhr, ort: x.ort, stelle: x.stelle }));
  const braucht = doppelt ? `Das gleiche Schriftstück liegt schon in „${doppelt.ordner}“.` : grund ?? (e?.fragen?.length ? e.fragen.join(' ') : !ein ? 'Bürohengst konnte das nicht sicher einordnen. Bitte ansehen.' : null);
  const still = (art === 'werbung' || ein?.dringlichkeit === 'ablegen') && !e?.rechnungen?.length && !e?.fristen?.length && !e?.termine?.length && !e?.entwurf && !braucht && !verdacht;
  const pdf = inhalt.anhaenge?.find((a) => !a.gefaehrlich && a.art === 'pdf');
  return {
    titel: ein?.titel || m?.betreff || stamm, absender: ein?.absender || m?.vonName || m?.vonAdresse || null, absender_zeile: m?.vonAdresse ?? null,
    art, dringlichkeit: ein?.dringlichkeit ?? null, quelle: inhalt.quelle, konto: f.konto ?? null,
    eingang: m?.datum ? lokal(m.datum) : eingangVon(f), datum: m?.datum ? heuteLokal(m.datum) : (e?.belege?.find((b) => b.datum)?.datum ?? null),
    worum: ein?.kurz ?? null, text: String(inhalt.text ?? '').slice(0, 50000), betraege, fristen, termine, stand: still && !doppelt ? 'abgelegt' : 'neu',
    braucht, verdacht, entwurf: e?.entwurf ?? null, sha256: sha, doppelt: doppelt ?? null, dateiVorne: pdf?.name ?? null,
    buerohengst: { modell: modellEinstellung().name, zeit: new Date().toISOString(), sek: Math.round(sek * 10) / 10, schritte: e?.schritte ?? 0,
      aufrufe: (e?.aufrufe ?? []).map((a) => ({ name: a.name, ok: a.ok })), hinweise: [...(inhalt.hinweise ?? []), ...(e?.hinweise ?? [])].slice(0, 8), ordnerGrund: ordnerGrund ?? null },
  };
}
const merken = (r, felder, sek) => {
  const h = heuteLokal(); if (Z.heute.tag !== h) Z.heute = { tag: h, zahl: 0, sek: 0 };
  Z.heute.zahl++; Z.heute.sek = Math.round((Z.heute.sek + sek) * 10) / 10;
  Z.letzte = [{ ordner: r.ordner, id: r.id, titel: felder.titel, art: felder.art, sek: Math.round(sek * 10) / 10, zeit: new Date().toISOString(), verdacht: !!felder.verdacht }, ...Z.letzte].slice(0, 8);
};

async function einenLesen(f) {
  const t0 = Date.now();
  if (f.ordner === P.KORB && !f.konto) f = { ...f, konto: kontoVon(f.id) };
  Z.aktuell = { ordner: f.ordner, id: f.id, seit: new Date().toISOString(), schritt: 'liest' };
  const sha = P.sha256(f.pfad), doppelt = P.gleichesSchriftstueck(sha);
  const inhalt = await lesen(f.pfad);
  let e = null, grund = null;
  if (!String(inhalt.text ?? '').replace(/\s/g, '')) grund = inhalt.hinweise?.[0] ? `Bürohengst konnte keinen Text lesen (${inhalt.hinweise[0]}). Bitte selbst ansehen.` : 'Bürohengst konnte keinen Text erkennen. Bitte selbst ansehen.';
  else { Z.aktuell.schritt = 'versteht'; e = await verstehen(kuerzen(inhalt.text), new Date()); }
  Z.aktuell.schritt = 'legt ab';
  const vorlaeufig = felderAus({ inhalt, e, f, sha, doppelt, sek: 0, grund });
  const ziel = grund ? { ordner: f.ordner, grund: 'nicht gelesen: bleibt hier' } : doppelt ? { ordner: doppelt.ordner, grund: 'gleiches Schriftstück liegt dort' }
    : P.ordnerFuer({ art: vorlaeufig.art, absender: vorlaeufig.absender, absender_zeile: vorlaeufig.absender_zeile, verdacht: vorlaeufig.verdacht });
  const sek = (Date.now() - t0) / 1000, felder = felderAus({ inhalt, e, f, sha, doppelt, sek, grund, ordnerGrund: ziel.grund });
  const anhaenge = (inhalt.anhaenge ?? []).filter((a) => !a.gefaehrlich && ['pdf', 'bild', 'dokument', 'text'].includes(a.art)).map((a) => ({ name: a.name, daten: a.daten }));
  const r = P.postenAblegen({ ordner: f.ordner, id: f.id, nach: ziel.ordner, felder, anhaenge, grund: ziel.grund });
  if (f.konto) kontoVergessen(f.id);
  merken(r, felder, sek);
  protokoll({ was: 'gelesen', von: f.ordner, nach: r.ordner, sek: Math.round(sek * 10) / 10, schritte: e?.schritte ?? 0, aufrufe: (e?.aufrufe ?? []).map((a) => `${a.name}${a.ok ? '' : '✗'}`), art: felder.art, verdacht: !!felder.verdacht, doppelt: !!doppelt });
}
async function neuLesen({ ordner, id }) {
  const t0 = Date.now(), pfad = P.postenOriginal(ordner, id); if (!pfad) return;
  Z.aktuell = { ordner, id, seit: new Date().toISOString(), schritt: 'liest' };
  const f = { ordner, id, pfad, mtimeMs: statSync(pfad).mtimeMs };
  const inhalt = await lesen(pfad);
  let e = null, grund = null;
  if (!String(inhalt.text ?? '').replace(/\s/g, '')) grund = 'Bürohengst konnte keinen Text erkennen. Bitte selbst ansehen.';
  else { Z.aktuell.schritt = 'versteht'; e = await verstehen(kuerzen(inhalt.text), new Date()); }
  const vorlaeufig = felderAus({ inhalt, e, f, sha: P.sha256(pfad), doppelt: null, sek: 0, grund });
  const ziel = grund ? { ordner, grund: null } : P.ordnerFuer({ art: vorlaeufig.art, absender: vorlaeufig.absender, absender_zeile: vorlaeufig.absender_zeile, verdacht: vorlaeufig.verdacht });
  const sek = (Date.now() - t0) / 1000, felder = felderAus({ inhalt, e, f, sha: P.sha256(pfad), doppelt: null, sek, grund, ordnerGrund: ziel.grund });
  delete felder.eingang;
  const r = P.postenNeuSchreiben({ ordner, id, nach: ziel.ordner, felder, grund: ziel.grund });
  merken(r, felder, sek);
  protokoll({ was: 'neu-gelesen', von: ordner, nach: r.ordner, sek: Math.round(sek * 10) / 10, schritte: e?.schritte ?? 0 });
}

let tabUhr = null;
export function tabellenSpaeter(ms = 2000) {
  clearTimeout(tabUhr);
  tabUhr = setTimeout(async () => { try { const { tabellenDateiSchreiben } = await import('./tabellen.mjs'); await tabellenDateiSchreiben(); } catch (e) { protokoll({ was: 'fehler-tabellen', fehler: e.message }); } }, ms);
  tabUhr.unref?.();
}

const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
const koerper = (req) => new Promise((ok, nein) => { let t = ''; req.setEncoding('utf8'); req.on('data', (d) => { t += d; if (t.length > 65536) { nein(new Error('zu groß')); req.destroy(); } }); req.on('end', () => { try { ok(t ? JSON.parse(t) : {}); } catch { nein(new Error('kein JSON')); } }); req.on('error', nein); });
export async function buerohengstApi(req, res, url, { eigeneSeite }) {
  const was = url.pathname.slice('/api/app/buerohengst'.length).replace(/^\//, '');
  try {
    if (req.method === 'GET') {
      if (was === '') return json(res, buerohengstZustand());
      if (was === 'regeln') return json(res, { regeln: Object.entries(P.regeln()).map(([schluessel, r]) => ({ schluessel, ...r })).sort((a, b) => a.name.localeCompare(b.name, 'de')) });
      return json(res, { fehler: 'unbekannt' }, 404);
    }
    if (req.method !== 'POST') return json(res, { fehler: 'Nur GET oder POST' }, 405);
    if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
    const o = await koerper(req);
    if (was === 'lesen') return json(res, jetztLesen({ ordner: o.ordner, id: o.id }));
    if (was === 'einstellen') return json(res, einstellen(o));
    if (was === 'entladen') return json(res, await modellEntladen());
    if (was === 'regel-weg') return json(res, { weg: P.regelWeg(String(o.schluessel ?? '')) });
    return json(res, { fehler: 'unbekannt' }, 404);
  } catch (e) { return json(res, { fehler: e.message }, Number.isInteger(e.code) ? e.code : 500); }
}
export async function probeLesen(f) { await einenLesen({ ...f, mtimeMs: f.mtimeMs ?? 0 }); return Z.letzte[0]; }
export const _zustand = Z;
