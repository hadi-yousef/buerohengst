import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, statSync, unlinkSync, writeFileSync, openSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { tmpdir, totalmem, freemem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const UEBERGANG = (() => {
  let u; try { u = JSON.parse(readFileSync(new URL('./speicher-uebergang.json', import.meta.url), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw new Error(`speicher-uebergang.json: ${e.message}`); }
  if ((u.variable != null && !/^[A-Z][A-Z0-9_]*$/.test(u.variable)) || (u.ordner != null && !/^(?!\.\.?$)[\w.-]+$/.test(u.ordner))) throw new Error('speicher-uebergang.json: „variable“ oder „ordner“ ungültig');
  return u;
})();
export const VARIABLEN = ['ENGINE_SPEICHER', ...(UEBERGANG.variable ? [UEBERGANG.variable] : [])];
export const ORDNER = join(tmpdir(), UEBERGANG.ordner || 'engine-speicher');
export function schalter(env = process.env) {
  const w = VARIABLEN.map((n) => env[n]).filter((x) => x != null && x !== '');
  return w.includes('aus') ? 'aus' : w.includes('waechter') ? 'waechter' : w[0] ?? '';
}
const schalterSetzen = (env, wert) => { for (const n of VARIABLEN) env[n] = wert; return env; };
const GB = 1024 ** 3;
export const GESAMT_GB = totalmem() / GB;
export const RESERVE_GB = Math.max(3, GESAMT_GB * 0.15);
const ANLAUF_S = 25;

const sysctl = (k) => { try { return execFileSync('sysctl', ['-n', k], { encoding: 'utf8' }).trim(); } catch { return null; } };

export function stand() {
  let verfuegbar = freemem() / GB, druck = 'normal', swapGB = 0;
  if (process.platform === 'darwin') {
    const lvl = Number(sysctl('kern.memorystatus_level'));
    if (lvl > 0) verfuegbar = GESAMT_GB * lvl / 100;
    druck = { 1: 'normal', 2: 'warnung', 4: 'kritisch' }[sysctl('kern.memorystatus_vm_pressure_level')] ?? 'normal';
    const m = (sysctl('vm.swapusage') ?? '').match(/used = ([\d.]+)M/); if (m) swapGB = +m[1] / 1024;
  } else if (process.platform === 'linux') {
    try { const m = readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s+(\d+)/); if (m) verfuegbar = +m[1] / 1024 ** 2; } catch { }
  }
  try { const p = join(ORDNER, 'probe-verfuegbar'); if (Date.now() - statSync(p).mtimeMs < 600_000) { verfuegbar = +readFileSync(p, 'utf8'); druck = 'normal'; } } catch { }
  if (druck === 'normal' && verfuegbar < RESERVE_GB * 0.5) druck = 'kritisch';
  else if (druck === 'normal' && verfuegbar < RESERVE_GB) druck = 'warnung';
  return { gesamtGB: GESAMT_GB, verfuegbarGB: verfuegbar, reserveGB: RESERVE_GB, druck, swapGB };
}

export const lebt = (pid) => { if (!Number.isInteger(pid) || pid <= 1) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

export function jobs() {
  if (!existsSync(ORDNER)) return [];
  const out = [];
  for (const f of readdirSync(ORDNER)) {
    if (!f.endsWith('.json')) continue;
    const p = join(ORDNER, f);
    try {
      const j = JSON.parse(readFileSync(p, 'utf8'));
      if (j.pid == null ? Date.now() - j.start < 60_000 : lebt(j.pid)) out.push(j); else unlinkSync(p);
    } catch { }
  }
  return out;
}

function schloss(fn) {
  const d = join(ORDNER, '.schloss');
  for (let i = 0; ; i++) {
    try { mkdirSync(d); break; } catch {
      try { if (Date.now() - statSync(d).mtimeMs > 10_000) rmdirSync(d); } catch { }
      if (i > 400) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try { return fn(); } finally { try { rmdirSync(d); } catch { } }
}

function waechterStarten() {
  if (process.platform === 'win32') return;
  const pidDatei = join(ORDNER, 'waechter.pid');
  schloss(() => {
    try { if (lebt(+readFileSync(pidDatei, 'utf8'))) return; } catch { }
    const log = openSync(join(ORDNER, 'waechter.log'), 'a');
    const w = spawn(process.execPath, [fileURLToPath(new URL('./speicherwaechter.mjs', import.meta.url))], { detached: true, stdio: ['ignore', log, log], env: schalterSetzen({ ...process.env }, 'waechter') });
    writeFileSync(pidDatei, String(w.pid));
    w.unref();
  });
}

const nichts = { pid() {}, frei() {} };
let NR = 0;

const EIGENE = [];
export async function platz(name, o = {}) {
  const s = schalter();
  if (s === 'aus' || s === 'waechter') return nichts;
  const eigen = !o.spaeter;
  if (eigen && s && s !== String(process.pid)) return nichts;
  mkdirSync(ORDNER, { recursive: true });
  waechterStarten();
  if (eigen && !o.mehrfach) for (const f of EIGENE.splice(0)) f();
  const bedarf = o.bedarfGB ?? 0.6, beginn = Date.now();
  let gemeldet = false, marke = null;
  for (;;) {
    marke = schloss(() => {
      const s = stand(), j = jobs(), jetzt = Date.now();
      const kommt = j.filter((x) => jetzt - x.start < ANLAUF_S * 1000).reduce((a, x) => a + x.bedarfGB, 0);
      const reicht = s.druck !== 'kritisch' && s.verfuegbarGB - kommt - bedarf >= s.reserveGB * (s.druck === 'warnung' ? 1.5 : 1);
      const allein = !j.length && s.druck !== 'kritisch' && s.verfuegbarGB - bedarf >= s.reserveGB * 0.5;
      if (!reicht && !allein) return { s, kommt };
      const m = { datei: `${process.pid}-${++NR}.json`, pid: eigen ? process.pid : null, name, bedarfGB: bedarf, prio: o.prio ?? 0, neustartbar: !!o.neustartbar, start: jetzt };
      writeFileSync(join(ORDNER, m.datei), JSON.stringify(m));
      return { m };
    });
    if (marke.m) break;
    if (!gemeldet) {
      console.error(`⏳ Speicherwächter: „${name}“ wartet auf freien Speicher (${marke.s.verfuegbarGB.toFixed(1)} GB verfügbar, ${marke.s.druck}; braucht ${bedarf} GB + ${marke.s.reserveGB.toFixed(1)} GB Reserve${marke.kommt ? ` + ${marke.kommt.toFixed(1)} GB für gerade gestartete Jobs` : ''})`);
      gemeldet = true;
    }
    if (Date.now() - beginn > 45 * 60_000) { console.error(`⚠ Speicherwächter: „${name}“ wartet seit 45 min – startet trotzdem`); break; }
    await new Promise((r) => setTimeout(r, 2000 + Math.random() * 1000));
  }
  if (gemeldet) console.error(`✓ Speicherwächter: „${name}“ startet (${((Date.now() - beginn) / 1000).toFixed(0)} s gewartet)`);
  const m = marke.m ?? { datei: `${process.pid}-${++NR}.json`, pid: eigen ? process.pid : null, name, bedarfGB: bedarf, prio: o.prio ?? 0, neustartbar: !!o.neustartbar, start: Date.now() };
  const datei = join(ORDNER, m.datei);
  if (!marke.m) writeFileSync(datei, JSON.stringify(m));
  const frei = () => { try { unlinkSync(datei); } catch { } };
  if (eigen) { schalterSetzen(process.env, String(process.pid)); process.on('exit', frei); if (!o.mehrfach) EIGENE.push(frei); } else process.on('exit', frei);
  return {
    pid(neu) { if (Number.isInteger(neu) && neu > 1) writeFileSync(datei, JSON.stringify({ ...m, pid: neu })); },
    frei,
  };
}
