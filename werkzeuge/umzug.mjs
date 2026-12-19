import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const gleich = (a, b) => resolve(a).normalize('NFC').toLowerCase() === resolve(b).normalize('NFC').toLowerCase();

function fehlendesKopieren(von, nach, z = { dateien: 0, schonDa: 0, verknuepfungen: 0 }) {
  mkdirSync(nach, { recursive: true });
  for (const n of readdirSync(von)) {
    const q = join(von, n), ziel = join(nach, n), s = lstatSync(q);
    if (s.isSymbolicLink()) { z.verknuepfungen++; continue; }
    if (s.isDirectory()) { fehlendesKopieren(q, ziel, z); continue; }
    if (!s.isFile()) continue;
    if (existsSync(ziel)) { z.schonDa++; continue; }
    copyFileSync(q, ziel); try { utimesSync(ziel, s.atime, s.mtime); } catch { }
    z.dateien++;
  }
  return z;
}

export function appKennung(execPath = process.execPath) {
  const m = /^(.+\.app)\/Contents\/Resources\/node\/bin\/node$/.exec(execPath); if (!m) return null;
  try { return (/<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/.exec(readFileSync(join(m[1], 'Contents', 'Info.plist'), 'utf8')) ?? [])[1] ?? null; } catch { return null; }
}

export function umziehen({ daten = process.env.ENGINE_DATEN, engine = null, execPath = process.execPath, heim = homedir(), plattform = process.platform } = {}) {
  if (!daten) return { lief: false, grund: 'ohne ENGINE_DATEN (Projektordner, kein Paket)' };
  daten = resolve(daten);
  const vermerk = join(daten, '.umzug.json');
  if (existsSync(vermerk)) return { lief: false, grund: 'schon gelaufen', vermerk };
  if (!engine) { try { engine = JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')); } catch { engine = {}; } }
  const frueher = engine.paket?.frueher ?? {}, ergebnis = { zeit: new Date().toISOString(), daten: [], fenster: [], fehler: [] };
  for (const name of Array.isArray(frueher.daten) ? frueher.daten : []) {
    if (typeof name !== 'string' || !name || name !== basename(name)) continue;
    const alt = join(dirname(daten), name);
    if (gleich(alt, daten) || !existsSync(alt)) continue;
    try { if (!lstatSync(alt).isDirectory()) continue; ergebnis.daten.push({ von: alt, nach: daten, ...fehlendesKopieren(alt, daten) }); } catch (e) { ergebnis.fehler.push(`${alt}: ${e.message}`); }
  }
  const neu = plattform === 'darwin' ? appKennung(execPath) : null;
  if (neu) for (const k of Array.isArray(frueher.kennung) ? frueher.kennung : []) {
    if (typeof k !== 'string' || !/^[A-Za-z0-9.-]+$/.test(k) || k === neu) continue;
    const alt = join(heim, 'Library', 'WebKit', k), ziel = join(heim, 'Library', 'WebKit', neu);
    if (!existsSync(alt)) continue;
    if (existsSync(ziel)) { ergebnis.fenster.push({ von: alt, nach: ziel, uebersprungen: 'Ziel gibt es schon' }); continue; }
    try { ergebnis.fenster.push({ von: alt, nach: ziel, ...fehlendesKopieren(alt, ziel) }); } catch (e) { ergebnis.fehler.push(`${alt}: ${e.message}`); }
  }
  try { mkdirSync(daten, { recursive: true }); writeFileSync(vermerk, `${JSON.stringify(ergebnis, null, 2)}\n`); } catch (e) { ergebnis.fehler.push(`Vermerk: ${e.message}`); }
  return { lief: true, ...ergebnis };
}

if (process.env.ENGINE_DATEN && !process.env.ENGINE_KEIN_UMZUG) {
  try {
    const r = umziehen();
    const n = r.lief ? [...r.daten, ...r.fenster].reduce((s, x) => s + (x.dateien ?? 0), 0) : 0;
    if (n || r.fehler?.length) console.log(`Umzug: ${n} Dateien aus den alten Orten kopiert${r.fehler?.length ? `, ${r.fehler.length} Fehler (siehe ${join(process.env.ENGINE_DATEN, '.umzug.json')})` : ''}`);
  } catch (e) { console.error(`Umzug: ${e.message}`); }
}
