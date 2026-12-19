import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { isAbsolute, join, parse } from 'node:path';
import { DATEN, WURZEL } from './stand.mjs';
import { KORB, ablageOrt, eingangAblegen, hinweisAblegen, nameOk, quellenAnbinden } from './post.mjs';
import { mailZerlegen } from './mime.mjs';
import { darunter, geheimLesen, geheimSetzen, geheimWeg } from './plattform.mjs';
import { dateiArt } from './lesen.mjs';

export const ARTEN = { gmail: 'Gmail', icloud: 'iCloud-Mail' };
export const ORDNER = 'ordner';
const TAKT_MS = 10 * 60_000, ERSTE_TAGE = 14, HOECHSTENS = 200;
const TAKT_ORDNER_MS = 60_000, RUHE_MS = 5000, GEMERKT_MAX = 20000;
const DATEI = () => join(process.env.ENGINE_BUEROHENGST_ORDNER || join(DATEN, 'ausgabe', 'buerohengst'), 'quellen.json');
const KONTEN = () => join(ablageOrt(), '.konten.json');
const imap = () => import('./imap.mjs');
const lesbar = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return {}; } };
const schreiben = (p, o) => { mkdirSync(join(p, '..'), { recursive: true }); const t = `${p}.neu`; writeFileSync(t, JSON.stringify(o, null, 2)); renameSync(t, p); };
const fehler = (t, code = 400) => Object.assign(new Error(t), { code });
const dienst = (art) => `Buerohengst ${ARTEN[art]}`;

export const quellenStand = () => lesbar(DATEI());
quellenAnbinden(() => quellenListe());
export function quellenListe() {
  const s = quellenStand();
  const o = s[ORDNER];
  const ordner = { id: ORDNER, name: 'Ordner', verbunden: !!o?.pfad, adresse: o?.pfad ? kurzPfad(o.pfad) : null, ordner: [], abholen: 'auto', zuletzt: o?.zuletzt ?? null, geholt: o?.geholt ?? 0,
    fehler: o?.fehler ?? null, holt: laeuft.has(ORDNER), stand: o?.pfad ? (o.fehler ? `Fehler: ${o.fehler}` : o.zuletzt ? 'verbunden' : 'verbunden, holt gleich') : 'nicht verbunden' };
  return [...Object.entries(ARTEN).map(([id, name]) => {
    const q = s[id];
    return { id, name, verbunden: !!q?.adresse, adresse: q?.adresse ?? null, ordner: q?.ordner ?? [], abholen: q?.abholen ?? 'auto', zuletzt: q?.zuletzt ?? null, geholt: q?.geholt ?? 0,
      fehler: q?.fehler ?? null, uebersprungen: q?.uebersprungen ?? [], holt: laeuft.has(id), stand: q?.adresse ? (q.fehler ? `Fehler: ${q.fehler}` : q.zuletzt ? 'verbunden' : 'verbunden, holt gleich') : 'nicht verbunden' };
  }), ordner];
}
const kurzPfad = (p) => (p === homedir() ? '~' : p.startsWith(`${homedir()}/`) ? `~${p.slice(homedir().length)}` : p);
export function kontoVon(name) { return lesbar(KONTEN())[name] ?? null; }
export function kontoVergessen(name) { const k = lesbar(KONTEN()); if (name in k) { delete k[name]; schreiben(KONTEN(), k); } }

const zugangAus = async (art, adresse, passwort) => {
  const { ANBIETER } = await imap(), a = ANBIETER[art]; if (!a) throw fehler('Diese Quelle gibt es nicht.', 404);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(adresse ?? '').trim())) throw fehler('Bitte die Mail-Adresse eintragen.');
  if (!passwort) throw fehler('Bitte das App-Passwort eintragen.');
  return { host: process.env.ENGINE_IMAP_HOST || a.host, port: Number(process.env.ENGINE_IMAP_PORT) || a.port, tls: process.env.ENGINE_IMAP_TLS !== 'aus', benutzer: String(adresse).trim(), passwort: String(passwort).replace(/\s+/g, '') };
};
export async function pruefen(o) {
  if (o?.art === ORDNER) return ordnerPruefen(o.pfad);
  const { art, adresse, passwort } = o;
  const { verbindungPruefen } = await imap(), z = await zugangAus(art, adresse, passwort);
  const r = await verbindungPruefen(z); return { ok: true, ordner: r.ordner };
}
export async function verbinden(o) {
  if (o?.art === ORDNER) return ordnerVerbinden(o.pfad);
  const { art, adresse, passwort, ordner, abholen } = o;
  const z = await zugangAus(art, adresse, passwort), { verbindungPruefen } = await imap();
  const r = await verbindungPruefen(z);
  const gewaehlt = (Array.isArray(ordner) && ordner.length ? ordner : ['INBOX']).filter((o) => r.ordner.includes(o) || o === 'INBOX').slice(0, 12);
  await geheimSetzen(dienst(art), z.benutzer, z.passwort);
  const s = quellenStand(); s[art] = { adresse: z.benutzer, ordner: gewaehlt.length ? gewaehlt : ['INBOX'], abholen: abholen === 'knopf' ? 'knopf' : 'auto', stand: {}, geholt: 0, zuletzt: null, fehler: null, seit: new Date().toISOString() };
  schreiben(DATEI(), s);
  holenSpaeter(art, 0);
  return { ok: true, ordner: s[art].ordner };
}
export async function trennen({ art }) {
  const s = quellenStand(), q = s[art]; if (!q) return { ok: true };
  if (art === ORDNER) { delete s[art]; schreiben(DATEI(), s); return { ok: true }; }
  try { await geheimWeg(dienst(art), q.adresse); } catch { }
  delete s[art]; schreiben(DATEI(), s); return { ok: true };
}

const laeuft = new Set();
export async function holen(art) {
  if (art === ORDNER) return ordnerHolen();
  if (laeuft.has(art)) return { laeuft: true };
  const s = quellenStand(), q = s[art]; if (!q?.adresse) throw fehler('Diese Quelle ist nicht verbunden.', 409);
  laeuft.add(art);
  try {
    const passwort = await geheimLesen(dienst(art), q.adresse);
    if (!passwort) throw fehler('Das App-Passwort fehlt im Schlüsselbund. Bitte neu verbinden.', 409);
    const { mailsHolen, mailDateiname } = await imap(), z = await zugangAus(art, q.adresse, passwort);
    const seitTag = new Date(Date.now() - ERSTE_TAGE * 86400e3).toISOString().slice(0, 10);
    const r = await mailsHolen(z, { ordner: q.ordner, stand: q.stand ?? {}, seitTag, hoechstens: HOECHSTENS });
    const korb = join(ablageOrt(), KORB); mkdirSync(korb, { recursive: true });
    const konten = lesbar(KONTEN());
    const geschrieben = new Map(); let schreibFehler = null;
    for (const m of r.mails) {
      try {
        const roh = mailDateiname(m, mailZerlegen(m.roh).betreff), stamm = roh.replace(/\.eml$/, ''); let name = roh, i = 2;
        while (existsSync(join(korb, name))) name = `${stamm} ${i++}.eml`;
        writeFileSync(join(korb, name), m.roh, { flag: 'wx' }); konten[name] = art;
        geschrieben.set(m.ordner, [...(geschrieben.get(m.ordner) ?? []), m.uid]);
      } catch (e) { schreibFehler = e; break; }
    }
    if (geschrieben.size) schreiben(KONTEN(), konten);
    let stand = r.stand;
    if (schreibFehler) {
      stand = { ...(q.stand ?? {}) };
      for (const [ordner, uids] of geschrieben) {
        const alleDa = r.mails.filter((m) => m.ordner === ordner).every((m) => uids.includes(m.uid));
        stand[ordner] = alleDa ? r.stand[ordner] : { ...r.stand[ordner], letzteUid: Math.max(...uids) };
      }
    }
    const neu = quellenStand();
    if (neu[art]) {
      const meld = uebersprungenMerken(neu[art].uebersprungen, r, art);
      neu[art] = { ...neu[art], stand, zuletzt: new Date().toISOString(), geholt: (neu[art].geholt ?? 0) + (schreibFehler ? [...geschrieben.values()].flat().length : r.mails.length), fehler: null, uebersprungen: meld }; schreiben(DATEI(), neu);
    }
    if (schreibFehler) throw schreibFehler;
    return { ok: true, neu: r.mails.length, uebersprungen: r.uebersprungen.length, mehr: r.mehr.length > 0 };
  } catch (e) {
    const neu = quellenStand(); if (neu[art]) { neu[art].fehler = e.message; schreiben(DATEI(), neu); }
    throw e;
  } finally { laeuft.delete(art); }
}

const MELDUNGEN_MAX = 50;
function uebersprungenMerken(alt, r, art) {
  const schluessel = (x) => `${x.ordner}\0${x.uid ?? ''}`, name = ARTEN[art] ?? art;
  const geholt = new Set(r.mails.map((m) => schluessel(m))), neu = new Map(r.uebersprungen.map((x) => [schluessel(x), x]));
  const behalten = (Array.isArray(alt) ? alt : []).filter((x) => x.uid != null && !geholt.has(schluessel(x)) && !neu.has(schluessel(x)) && x.endgueltig === true);
  const gemeldet = new Map((Array.isArray(alt) ? alt : []).filter((x) => x.gemeldet).map((x) => [schluessel(x), true]));
  const liste = [...behalten];
  for (const x of neu.values()) {
    const eintrag = { ordner: x.ordner, uid: x.uid ?? null, grund: x.grund, endgueltig: x.endgueltig === true, zeit: new Date().toISOString(), ...(x.versuche ? { versuche: x.versuche } : {}), gemeldet: !!gemeldet.get(schluessel(x)) };
    if (!eintrag.gemeldet && (eintrag.endgueltig || eintrag.uid == null)) {
      try {
        hinweisAblegen({ titel: eintrag.uid == null ? `${name}: Ordner „${eintrag.ordner}“ nicht lesbar` : `${name}: Mail nicht abgeholt (Ordner „${eintrag.ordner}“, Nr. ${eintrag.uid})`,
          braucht: eintrag.uid == null ? `Bürohengst kann den Ordner „${eintrag.ordner}“ nicht lesen (${eintrag.grund}). Bitte in der Quelle prüfen.` : `Bürohengst hat eine Mail nicht abgeholt: ${eintrag.grund} Bitte selbst im Postfach ansehen.`,
          worum: `Ordner „${eintrag.ordner}“${eintrag.uid == null ? '' : `, Nr. ${eintrag.uid}`}`, quelle: 'mail', konto: art });
        eintrag.gemeldet = true;
      } catch { }
    }
    liste.push(eintrag);
  }
  return liste.slice(-MELDUNGEN_MAX);
}

const zugriffText = (e) => (e?.code === 'EPERM' || e?.code === 'EACCES'
  ? 'Kein Zugriff auf den Ordner. Erlaube der App den Zugriff unter Systemeinstellungen › Datenschutz & Sicherheit › Dateien & Ordner (oder Voller Festplattenzugriff).'
  : e?.code === 'ENOENT' || e?.code === 'ENOTDIR' ? 'Diesen Ordner gibt es nicht (mehr).' : `Der Ordner lässt sich nicht lesen (${e?.code ?? e?.message}).`);
const dateienVon = (ordner) => readdirSync(ordner, { withFileTypes: true }).filter((e) => e.isFile() && nameOk(e.name));
export function ordnerPruefen(roh) {
  let p = String(roh ?? '').trim();
  if (p === '~' || p.startsWith('~/')) p = join(homedir(), p.slice(1));
  if (!p || !isAbsolute(p) || /[\u0000-\u001f]/.test(p)) throw fehler('Bitte den ganzen Pfad des Ordners eintragen, zum Beispiel ~/Library/Mobile Documents/com~apple~CloudDocs/Scanner.');
  let echt; try { echt = realpathSync(p); } catch (e) { throw fehler(zugriffText(e)); }
  let st; try { st = statSync(echt); } catch (e) { throw fehler(zugriffText(e)); }
  if (!st.isDirectory()) throw fehler('Das ist kein Ordner.');
  if (echt === parse(echt).root) throw fehler('Der oberste Ordner des Mac taugt nicht als Quelle.');
  let dateien; try { dateien = dateienVon(echt); } catch (e) { throw fehler(zugriffText(e)); }
  let ablage = null; try { ablage = realpathSync(ablageOrt()); } catch { }
  if (ablage && (echt === ablage || darunter(ablage, echt))) throw fehler('Dieser Ordner liegt in der Ablage. Dort liest Bürohengst sowieso.');
  return { ok: true, echt, pfad: kurzPfad(echt), dateien: dateien.filter((e) => dateiArt(e.name)).length };
}
export async function ordnerVerbinden(pfad) {
  const r = ordnerPruefen(pfad), s = quellenStand();
  s[ORDNER] = { pfad: r.echt, seitMs: Date.now() - ERSTE_TAGE * 86400e3, gemerkt: [], geholt: 0, zuletzt: null, fehler: null, seit: new Date().toISOString() };
  schreiben(DATEI(), s);
  holenSpaeter(ORDNER, 0);
  return { ok: true, pfad: r.pfad, dateien: r.dateien };
}
export async function ordnerHolen() {
  if (laeuft.has(ORDNER)) return { laeuft: true };
  const q0 = quellenStand()[ORDNER]; if (!q0?.pfad) throw fehler('Diese Quelle ist nicht verbunden.', 409);
  laeuft.add(ORDNER);
  try {
    let namen; try { namen = dateienVon(q0.pfad).sort((a, b) => a.name.localeCompare(b.name, 'de')); } catch (e) { throw fehler(zugriffText(e), 409); }
    const gemerkt = Array.isArray(q0.gemerkt) ? q0.gemerkt : [], bekannt = new Set(gemerkt.map((x) => `${x.n}\0${x.g}\0${x.m}`)), shas = new Set(gemerkt.map((x) => x.s));
    const neuGemerkt = [], jetzt = Date.now(), r = { neu: 0, doppelt: 0, uebersprungen: 0, wartet: 0 };
    const max = Number(process.env.ENGINE_EINGANG_MAX) > 0 ? Number(process.env.ENGINE_EINGANG_MAX) : 60e6;
    for (const e of namen) {
      if (!dateiArt(e.name)) { r.uebersprungen++; continue; }
      const pfad = join(q0.pfad, e.name); let st; try { st = statSync(pfad); } catch { continue; }
      if (Math.max(st.birthtimeMs, st.mtimeMs) < (q0.seitMs ?? 0)) continue;
      if (!st.size || st.size > max) { r.uebersprungen++; continue; }
      if (jetzt - st.mtimeMs < RUHE_MS) { r.wartet++; continue; }
      if (bekannt.has(`${e.name}\0${st.size}\0${st.mtimeMs}`)) continue;
      let daten; try { daten = readFileSync(pfad); } catch (x) { throw fehler(zugriffText(x), 409); }
      const merk = { s: createHash('sha256').update(daten).digest('hex'), n: e.name, g: st.size, m: st.mtimeMs };
      if (shas.has(merk.s)) { neuGemerkt.push(merk); r.doppelt++; continue; }
      try { const a = eingangAblegen({ name: e.name, daten, wer: 'Ordner-Quelle' }); if (a.doppelt) r.doppelt++; else r.neu++; }
      catch (x) { if (x.code !== 400 && x.code !== 413) throw x; r.uebersprungen++; }
      neuGemerkt.push(merk); shas.add(merk.s);
    }
    const neu = quellenStand();
    if (neu[ORDNER]) { neu[ORDNER] = { ...neu[ORDNER], gemerkt: [...(neu[ORDNER].gemerkt ?? []), ...neuGemerkt].slice(-GEMERKT_MAX), zuletzt: new Date().toISOString(), geholt: (neu[ORDNER].geholt ?? 0) + r.neu, fehler: null }; schreiben(DATEI(), neu); }
    return { ok: true, ...r };
  } catch (e) {
    const neu = quellenStand(); if (neu[ORDNER]) { neu[ORDNER].fehler = e.message; schreiben(DATEI(), neu); }
    throw e;
  } finally { laeuft.delete(ORDNER); }
}
const uhren = new Map();
function holenSpaeter(art, ms) { clearTimeout(uhren.get(art)); const u = setTimeout(() => holen(art).catch(() => {}), ms); u.unref?.(); uhren.set(art, u); }
let takt = null, taktOrdner = null;
export function quellenStarten() {
  if (takt) return;
  takt = setInterval(() => { for (const [art, q] of Object.entries(quellenStand())) if (q?.adresse && q.abholen !== 'knopf') holen(art).catch(() => {}); }, TAKT_MS);
  takt.unref?.();
  for (const [art, q] of Object.entries(quellenStand())) if (q?.adresse && q.abholen !== 'knopf') holenSpaeter(art, 20_000);
  taktOrdner = setInterval(() => { if (quellenStand()[ORDNER]?.pfad) ordnerHolen().catch(() => {}); }, TAKT_ORDNER_MS); taktOrdner.unref?.();
  if (quellenStand()[ORDNER]?.pfad) holenSpaeter(ORDNER, 5000);
}

const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
const koerper = (req) => new Promise((ok, nein) => { let t = ''; req.setEncoding('utf8'); req.on('data', (d) => { t += d; if (t.length > 16384) { nein(fehler('zu groß', 413)); req.destroy(); } }); req.on('end', () => { try { ok(t ? JSON.parse(t) : {}); } catch { nein(fehler('kein JSON')); } }); req.on('error', nein); });
export async function quellenApi(req, res, url, { eigeneSeite }) {
  const was = url.pathname.slice('/api/app/quellen'.length).replace(/^\//, '');
  try {
    if (req.method === 'GET' && was === '') return json(res, { quellen: quellenListe() });
    if (req.method !== 'POST') return json(res, { fehler: 'unbekannt' }, 404);
    if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
    const o = await koerper(req);
    if (!ARTEN[o.art] && o.art !== ORDNER) return json(res, { fehler: 'Diese Quelle gibt es nicht.' }, 404);
    if (was === 'pruefen') return json(res, await pruefen(o));
    if (was === 'verbinden') return json(res, await verbinden(o));
    if (was === 'holen') return json(res, await holen(o.art));
    if (was === 'trennen') return json(res, await trennen(o));
    return json(res, { fehler: 'unbekannt' }, 404);
  } catch (e) { return json(res, { fehler: e.message }, Number.isInteger(e.code) ? e.code : 502); }
}
