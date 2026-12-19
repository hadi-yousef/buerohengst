import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const HEIMAT = 'ENGINE_HEIMAT', HEIMAT_DATEN = 'ENGINE_HEIMAT_DATEN', HEIMAT_PORT = 'ENGINE_HEIMAT_PORT';
export const INTERN = Object.freeze(['ENGINE_DIENST_ADRESSE', 'ENGINE_DIENST_CODE', 'ENGINE_FENSTER', 'ENGINE_WEB_NEU', 'ENGINE_WEB_RUHE_MS',
  'ENGINE_AKTION_SCHLUESSEL', 'ENGINE_RIEGEL', 'ENGINE_RIEGEL_ADRESSE', 'ENGINE_RIEGEL_GESPRAECH', 'ENGINE_RIEGEL_NODE']);
const KENNZEICHEN = new Set([HEIMAT, HEIMAT_DATEN, HEIMAT_PORT]);
const SYSTEM = /^(PATH|HOME|USER|SHELL|TMPDIR|TEMP|TMP|LANG|PWD|NODE_|NPM_|DYLD_|LD_|LC_)/;
const NAMEN_CACHE = new Map();
export function eigeneLaufzeitNamen(wurzel) {
  if (!wurzel) return [];
  if (!NAMEN_CACHE.has(wurzel)) {
    let l = []; try { l = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).heimat?.namen ?? []; } catch { }
    NAMEN_CACHE.set(wurzel, (Array.isArray(l) ? l : []).filter((n) => typeof n === 'string' && /^[A-Z][A-Z0-9_]*$/.test(n) && !SYSTEM.test(n) && n !== 'ENGINE_' && !n.startsWith('ENGINE_HEIMAT')));
  }
  return NAMEN_CACHE.get(wurzel);
}
const giltFuer = (namen) => (k) => !KENNZEICHEN.has(k) && (k.startsWith('ENGINE_') || k === 'AUFNAHMEN_ORDNER' || namen.some((n) => (n.endsWith('_') ? k.startsWith(n) : k === n)));

export function echt(p) {
  const voll = resolve(p), rest = [];
  for (let a = voll; ;) {
    try { return join(realpathSync(a), ...rest); } catch { }
    const o = dirname(a); if (o === a) return voll;
    rest.unshift(basename(a)); a = o;
  }
}
export function drin(pfad, ordner) { const r = relative(ordner, pfad); return r === '' || (r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r)); }
const gleich = (a, b) => relative(a, b) === '';
function pfadeIn(wert) {
  const t = String(wert);
  if (t.startsWith('{')) { try { return Object.values(JSON.parse(t)).flatMap((x) => (typeof x === 'string' ? pfadeIn(x) : [])); } catch { } }
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? [] : t.split(delimiter).filter((x) => x && isAbsolute(x));
}
function portVon(wurzel) { try { return Number(JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).port) || null; } catch { return null; } }
function naechsteEngine(e) {
  for (let a = e; ; a = dirname(a)) { if (existsSync(join(a, 'engine.json'))) return a; if (dirname(a) === a) return null; }
}

export function fremdeWerte(env, wurzel, { waechter = false } = {}) {
  const eigen = echt(wurzel), weg = new Set(), ports = new Set();
  if (waechter) for (const k of INTERN) if (env[k] !== undefined) weg.add(k);
  const marke = env[HEIMAT] && isAbsolute(env[HEIMAT]) ? echt(env[HEIMAT]) : null;
  const gilt = giltFuer([...eigeneLaufzeitNamen(wurzel), ...(marke ? eigeneLaufzeitNamen(marke) : [])]);
  if (marke && gleich(marke, eigen)) return { namen: [...weg], pfad: null };
  const fremd = [];
  if (marke) {
    fremd.push({ ordner: marke, wurzel: marke });
    if (env[HEIMAT_DATEN] && isAbsolute(env[HEIMAT_DATEN])) fremd.push({ ordner: echt(env[HEIMAT_DATEN]), wurzel: marke });
    ports.add(portVon(marke)); ports.add(Number(env[HEIMAT_PORT]) || null);
  }
  const besitzer = (p) => {
    const e = echt(p), naechste = naechsteEngine(e);
    const kandidaten = [{ ordner: eigen, wurzel: null }, ...fremd, ...(naechste ? [{ ordner: naechste, wurzel: gleich(naechste, eigen) ? null : naechste }] : [])];
    let best = null;
    for (const k of kandidaten) if (drin(e, k.ordner) && (!best || k.ordner.length > best.ordner.length || (k.ordner.length === best.ordner.length && !k.wurzel))) best = k;
    return best?.wurzel ?? null;
  };
  for (const [k, v] of Object.entries(env)) {
    if (!gilt(k) || weg.has(k) || typeof v !== 'string') continue;
    const engines = pfadeIn(v).map(besitzer).filter(Boolean);
    if (engines.length) { weg.add(k); for (const w of engines) ports.add(portVon(w)); }
  }
  let pfad = null;
  if (waechter && env.PATH) {
    const teile = String(env.PATH).split(delimiter);
    const bleibt = teile.filter((t) => { const w = t && isAbsolute(t) ? besitzer(t) : null; if (w) ports.add(portVon(w)); return !w; });
    if (bleibt.length !== teile.length) pfad = bleibt.join(delimiter);
  }
  ports.delete(null);
  if (env.PORT && !env.ENGINE_ELTERN && ports.has(Number(env.PORT))) weg.add('PORT');
  return { namen: [...weg], pfad };
}

export function heimatPruefen(wurzel, { waechter = false, env = process.env, melden = (t) => process.stderr.write(`${t}\n`) } = {}) {
  const r = fremdeWerte(env, wurzel, { waechter });
  for (const k of r.namen) delete env[k];
  if (r.pfad !== null) env.PATH = r.pfad;
  const was = [...r.namen, ...(r.pfad !== null ? ['PATH (Einträge in einer fremden Engine)'] : [])];
  if (was.length && melden) melden(`Umgebung: ${was.join(', ')} verworfen, gehört nicht zu dieser Engine`);
  return r;
}

export function heimatSetzen(env, { wurzel, daten = wurzel, port = null }) {
  env[HEIMAT] = echt(wurzel);
  if (daten && !gleich(echt(daten), env[HEIMAT])) env[HEIMAT_DATEN] = resolve(daten); else delete env[HEIMAT_DATEN];
  if (port) env[HEIMAT_PORT] = String(port); else delete env[HEIMAT_PORT];
  return env;
}
