import { spawn, spawnSync } from 'node:child_process';
import { connect, createServer } from 'node:net';
import { accessSync, chmodSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, extname, join, relative, isAbsolute, dirname, sep } from 'node:path';

export const istWin = process.platform === 'win32';
export const istMac = process.platform === 'darwin';
const SITZUNG = ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_SESSION_ATTENDED', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_EXECPATH', 'CLAUDE_CODE_SSE_PORT', 'CLAUDE_PID', 'CLAUDE_EFFORT',
  'CLAUDE_AGENT_SDK_VERSION', 'T3CODE_THREAD_ID',
  'ENGINE_AGENT_KONTO', 'ENGINE_GESPRAECH'];
const ausAgent = (quelle) => SITZUNG.some((k) => k in quelle);
export function eigeneUmgebung(quelle = process.env) {
  const env = { ...quelle };
  for (const k of SITZUNG) delete env[k];
  if (ausAgent(quelle)) delete env.CLAUDE_CONFIG_DIR;
  if (quelle.ENGINE_CLAUDE_KONTO) env.CLAUDE_CONFIG_DIR = quelle.ENGINE_CLAUDE_KONTO;
  return env;
}
let laufzeitNamen = null;
export function eigeneNamen(wurzel = join(import.meta.dirname, '..')) {
  if (laufzeitNamen && laufzeitNamen.wurzel === wurzel) return laufzeitNamen.namen;
  let l = []; try { l = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).heimat?.namen ?? []; } catch { }
  const namen = (Array.isArray(l) ? l : []).filter((n) => typeof n === 'string' && /^[A-Z][A-Z0-9_]*$/.test(n) && !/^(PATH|HOME|USER|SHELL|TMPDIR|TEMP|TMP|LANG|PWD|NODE_|NPM_|DYLD_|LD_|LC_)/.test(n) && n !== 'ENGINE_' && !n.startsWith('ENGINE_HEIMAT'));
  laufzeitNamen = { wurzel, namen }; return namen;
}
const LAUFZEIT = (k) => /^ENGINE_/i.test(k) || /^(AUFNAHMEN_ORDNER|PORT)$/i.test(k) || eigeneNamen().some((n) => (n.endsWith('_') ? k.startsWith(n) : k === n));
export function fremdeUmgebung(quelle = process.env) {
  const env = eigeneUmgebung(quelle);
  for (const k of Object.keys(env)) if (LAUFZEIT(k)) delete env[k];
  if (quelle.ENGINE_CLAUDE_KONTO) { if (quelle.CLAUDE_CONFIG_DIR && !ausAgent(quelle)) env.CLAUDE_CONFIG_DIR = quelle.CLAUDE_CONFIG_DIR; else delete env.CLAUDE_CONFIG_DIR; }
  return env;
}
export const mitVorgabe = (opts = {}) => ({ windowsHide: true, ...opts, env: opts.env ?? eigeneUmgebung() });

export const dateiManager = istWin ? 'Explorer' : 'Finder';
export const downloads = () => process.env.ENGINE_DOWNLOADS_ORDNER || join(homedir(), 'Downloads');
const losgeloest = (befehl, args) => { const k = spawn(befehl, args, mitVorgabe({ detached: true, stdio: 'ignore', env: fremdeUmgebung() })); k.on('error', () => {}); k.unref(); };
export function oeffnen(pfad) {
  if (!existsSync(pfad)) throw new Error('Datei nicht gefunden');
  if (process.env.ENGINE_NICHT_OEFFNEN) return { pfad, art: statSync(pfad).isDirectory() ? 'ordner' : 'datei', probe: true };
  if (istMac) losgeloest('open', [pfad]); else if (istWin) losgeloest('explorer.exe', [pfad]); else losgeloest('xdg-open', [pfad]);
  return { pfad, art: statSync(pfad).isDirectory() ? 'ordner' : 'datei' };
}
export function webcalOeffnen(url) {
  if (!/^webcal:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api\/app\/post\/kalender\.ics$/.test(String(url))) throw new Error('Abonnieren geht nur mit dem eigenen Kalender dieses Rechners.');
  if (process.env.ENGINE_NICHT_OEFFNEN) return { url, probe: true };
  if (!istMac) throw new Error('Das Abonnieren geht nur am Mac. Die Adresse kann man in jedes Kalender-Programm eintragen.');
  losgeloest('open', [url]); return { url };
}
export function zeigen(pfad) {
  if (!existsSync(pfad)) throw new Error('Datei nicht gefunden');
  if (process.env.ENGINE_NICHT_OEFFNEN) return { pfad, probe: true };
  if (istMac) losgeloest('open', ['-R', pfad]); else if (istWin) losgeloest('explorer.exe', [`/select,${pfad}`]); else losgeloest('xdg-open', [dirname(pfad)]);
  return { pfad };
}

const ausfuehrbar = (p) => { try { if (!statSync(p).isFile()) return false; if (!istWin) accessSync(p, constants.X_OK); return true; } catch { return false; } };
function imPfad(name) {
  const endungen = istWin ? ['.exe', ''] : [''];
  for (const d of String(process.env.PATH ?? '').split(delimiter).filter(Boolean)) for (const e of endungen) { const p = join(d.replace(/^"(.*)"$/, '$1'), name + e); if (ausfuehrbar(p)) return p; }
  return null;
}
const wingetLinks = () => (process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links') : null);
function nvm(name) { try { const d = join(homedir(), '.nvm', 'versions', 'node'); return readdirSync(d).sort().reverse().map((x) => join(d, x, 'bin', name)); } catch { return []; } }
function ausUmgebung(variable) {
  const v = process.env[variable]; if (!v) return undefined;
  return /\.m?js$/.test(v) && existsSync(v) ? { befehl: process.execPath, vorne: [v], pfad: v, quelle: variable } : ausfuehrbar(v) ? { befehl: v, vorne: [], pfad: v, quelle: variable } : null;
}


export function codexApp(lokal = process.env.LOCALAPPDATA) {
  const d = lokal && join(lokal, 'OpenAI', 'Codex', 'bin');
  try { return readdirSync(d).map((x) => join(d, x, 'codex.exe')).filter(ausfuehrbar).sort((x, y) => statSync(y).mtimeMs - statSync(x).mtimeMs); } catch { return []; }
}


const uhr = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
export function papierkorbZiel(ziel) {
  if (!existsSync(ziel)) return ziel;
  let ende = ''; try { if (statSync(ziel).isFile()) ende = extname(ziel); } catch { }
  const stamm = ende ? ziel.slice(0, -ende.length) : ziel, u = uhr();
  let p = `${stamm}-${u}${ende}`; for (let i = 2; existsSync(p); i++) p = `${stamm}-${u}-${i}${ende}`;
  return p;
}
export function papierkorb(thema, { belegt = [] } = {}) {
  if (!/^[\w-]+$/.test(thema)) throw new Error(`Papierkorb: ungültiges Thema „${thema}“`);
  const d = new Date(), tag = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let p = join(process.env.ENGINE_PAPIERKORB || (process.env.ENGINE_DATEN ? join(process.env.ENGINE_DATEN, 'papierkorb') : istWin ? 'C:\\Papierkorb' : join(homedir(), 'Papierkorb')), `${tag}-${thema}`);
  if (belegt.some((r) => existsSync(join(p, r)))) p = papierkorbZiel(p);
  mkdirSync(p, { recursive: true }); return p;
}

export function darunter(ordner, pfad) { const r = relative(ordner, pfad); return !!r && !r.startsWith('..') && !isAbsolute(r); }

const KINDER = new Set();
export function mitnehmen(kind) { if (kind?.pid) { KINDER.add(kind); kind.once('exit', () => KINDER.delete(kind)); } return kind; }
export const kinderZahl = () => KINDER.size;
export function kinderBeenden(signal) {
  for (const k of KINDER) if (k.exitCode === null && k.signalCode === null) try { baumBeenden(k, signal); } catch { }
  KINDER.clear();
}

function ersterDa(variable, orte, name) {
  const v = process.env[variable]; if (v) return ausfuehrbar(v) ? v : null;
  for (const p of orte) if (p && ausfuehrbar(p)) return p;
  return imPfad(name);
}
const PF = () => process.env.ProgramFiles || 'C:\\Program Files';
export function blender() {
  const orte = istMac ? ['/Applications/Blender.app/Contents/MacOS/Blender', join(homedir(), 'Applications', 'Blender.app', 'Contents', 'MacOS', 'Blender')] : [];
  if (istWin) { const bf = join(PF(), 'Blender Foundation'); try { for (const d of readdirSync(bf).filter((x) => /^Blender\b/i.test(x)).sort().reverse()) orte.push(join(bf, d, 'blender.exe')); } catch { } }
  return ersterDa('BLENDER', orte, 'blender');
}
export const git = () => ersterDa('GIT', istMac ? ['/usr/bin/git', '/opt/homebrew/bin/git'] : [], 'git');
export const pdftoppm = () => ersterDa('PDFTOPPM', istMac ? ['/opt/homebrew/bin/pdftoppm', '/usr/local/bin/pdftoppm'] : [], 'pdftoppm');
export const pdfinfo = () => ersterDa('PDFINFO', istMac ? ['/opt/homebrew/bin/pdfinfo', '/usr/local/bin/pdfinfo'] : [], 'pdfinfo');
export const pdftotext = () => ersterDa('PDFTOTEXT', istMac ? ['/opt/homebrew/bin/pdftotext', '/usr/local/bin/pdftotext'] : [], 'pdftotext');
export const textutil = () => (istMac ? ersterDa('TEXTUTIL', ['/usr/bin/textutil'], 'textutil') : null);
export const libreoffice = () => ersterDa('SOFFICE', istMac ? ['/Applications/LibreOffice.app/Contents/MacOS/soffice'] : istWin ? [join(PF(), 'LibreOffice', 'program', 'soffice.exe')] : [], 'soffice');
export const chrome = () => ersterDa('CHROME', istMac ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', join(homedir(), 'Applications', 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'), '/Applications/Chromium.app/Contents/MacOS/Chromium']
  : istWin ? [join(PF(), 'Google', 'Chrome', 'Application', 'chrome.exe'), join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'), join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe')] : [],
istWin ? 'chrome' : 'google-chrome');

export function chromeTemp(profil, windows = istWin) {
  if (!windows) return {};
  const temp = join(profil, 'temp');
  mkdirSync(temp, { recursive: true });
  return { env: { ...fremdeUmgebung(), TEMP: temp, TMP: temp } };
}


export function laufen(prog, args, { ms = 30000, cwd, eigene = false } = {}) {
  return new Promise((ok) => {
    if (!prog) return ok(null);
    const k = spawn(prog, args.map(String), mitVorgabe({ cwd, stdio: ['ignore', 'pipe', 'ignore'], env: eigene ? eigeneUmgebung() : fremdeUmgebung() })); let aus = '';
    const uhr = setTimeout(() => { try { k.kill(); } catch { } }, ms); uhr.unref?.();
    k.stdout.setEncoding('utf8').on('data', (d) => { if (aus.length < 2e7) aus += d; });
    k.on('error', () => { clearTimeout(uhr); ok(null); });
    k.on('close', (code) => { clearTimeout(uhr); ok(code === 0 ? aus : null); });
  });
}

const IMPORT = { glb: 'bpy.ops.import_scene.gltf(filepath=P)', gltf: 'bpy.ops.import_scene.gltf(filepath=P)', stl: 'bpy.ops.wm.stl_import(filepath=P)', obj: 'bpy.ops.wm.obj_import(filepath=P)',
  fbx: 'bpy.ops.import_scene.fbx(filepath=P)', usdz: 'bpy.ops.wm.usd_import(filepath=P)' };
export function blenderArgs(datei) {
  const e = String(datei).split('.').pop().toLowerCase();
  if (e === 'blend') return [datei];
  if (!IMPORT[e]) return null;
  return ['--factory-startup', '--python-expr', `import bpy\nP = ${JSON.stringify(datei)}\nbpy.ops.wm.read_homefile(use_empty=True)\n${IMPORT[e]}`];
}
export function blenderOeffnen(datei) {
  if (!existsSync(datei)) throw new Error('Datei nicht gefunden');
  const args = blenderArgs(datei); if (!args) throw new Error('Dieses Format öffnet Blender nicht');
  const b = blender(); if (!b) throw new Error('Blender nicht gefunden (Umgebungsvariable BLENDER auf das Programm setzen)');
  if (process.env.ENGINE_NICHT_OEFFNEN) return { probe: true, blender: b, args };
  losgeloest(b, args); return { blender: b, args };
}


export function innerhalb(pfad, ordner, { selbst = false } = {}) {
  const r = relative(ordner, pfad);
  if (r === '') return selbst;
  return r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r);
}
export const mitSchraegstrich = (p) => (sep === '/' ? p : p.split(sep).join('/'));
const noetig = (p, was, variable) => { if (p) return p; throw new Error(`${was} nicht gefunden: Umgebungsvariable ${variable} auf das Programm setzen`); };
export const blenderNoetig = () => noetig(blender(), 'Blender', 'BLENDER');
export const ffmpeg = () => noetig(ersterDa('FFMPEG', istMac ? ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'] : istWin && wingetLinks() ? [join(wingetLinks(), 'ffmpeg.exe')] : [], 'ffmpeg'), 'ffmpeg', 'FFMPEG');
export const ffprobe = () => noetig(ersterDa('FFPROBE', istMac ? ['/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe'] : istWin && wingetLinks() ? [join(wingetLinks(), 'ffprobe.exe')] : [], 'ffprobe'), 'ffprobe', 'FFPROBE');

export function baumBeenden(kind, signal) {
  const pid = typeof kind === 'number' ? kind : kind?.pid;
  if (!pid) return false;
  if (typeof kind === 'object' && (kind.exitCode !== null || kind.signalCode !== null)) return false;
  if (istWin) return spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).status === 0;
  if (typeof kind === 'number') { try { process.kill(pid, signal); return true; } catch { return false; } }
  return kind.kill(signal);
}
export function gruppeBeenden(kind) {
  if (!kind?.pid || kind.exitCode !== null || kind.signalCode !== null) return false;
  if (istWin) return baumBeenden(kind);
  try { process.kill(-kind.pid, 'SIGTERM'); } catch { try { kind.kill('SIGTERM'); } catch { return false; } }
  setTimeout(() => { try { process.kill(-kind.pid, 'SIGKILL'); } catch { } }, 3000).unref();
  return true;
}
export function befehlszeile(pid) {
  if (!(pid > 0)) return null;
  const r = istWin
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; (Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`], { encoding: 'utf8', windowsHide: true, timeout: 20000 })
    : spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}
export function speicherGB(pid) {
  if (!(pid > 1)) return null;
  const r = istWin
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid}).PeakWorkingSet64`], { encoding: 'utf8', windowsHide: true, timeout: 20000 })
    : spawnSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 });
  const z = r.status === 0 ? Number(String(r.stdout).trim()) : NaN;
  return Number.isFinite(z) && z > 0 ? (istWin ? z / 1024 ** 3 : z / 1024 ** 2) : null;
}
export function lmStudioLaeuft() {
  if (istWin) { const r = spawnSync('tasklist', ['/FI', 'IMAGENAME eq LM Studio.exe', '/NH'], mitVorgabe({ encoding: 'utf8', timeout: 5000 })); return /LM Studio\.exe/i.test(r.stdout ?? ''); }
  const r = spawnSync('pgrep', ['-f', 'LM Studio.app/Contents/MacOS/LM Studio'], { encoding: 'utf8', timeout: 5000 });
  return r.status === 0 && !!(r.stdout ?? '').trim();
}
export function lmStudioEntladen({ laeuft = lmStudioLaeuft, lms = null } = {}) {
  if (!laeuft()) return false;
  const bin = lms ?? [join(homedir(), '.lmstudio', 'bin', istWin ? 'lms.exe' : 'lms')].find(ausfuehrbar) ?? imPfad('lms');
  if (!bin) return false;
  return spawnSync(bin, ['unload', '--all'], { stdio: 'ignore', timeout: 20000 }).status === 0;
}
const BELEGT = new Set(['EPERM', 'EBUSY', 'EACCES']), NOCHMAL = (e) => BELEGT.has(e.code) || e.code === 'ENOTEMPTY';
const warten = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export function ersetzen(von, nach) {
  if (!istWin) return renameSync(von, nach);
  for (let i = 1; ; i++) { try { return renameSync(von, nach); } catch (e) { if (i >= 8 || !BELEGT.has(e.code)) throw e; warten(Math.min(100 * i, 500)); } }
}
export function weg(pfad) {
  if (!istWin) return rmSync(pfad, { recursive: true, force: true });
  for (let i = 1; ; i++) { try { return rmSync(pfad, { recursive: true, force: true }); } catch (e) { if (i >= 10 || !NOCHMAL(e)) throw e; warten(300); } }
}

const ersatzSchluessel = () => (process.env.ENGINE_SCHLUESSEL_ORDNER ? join(process.env.ENGINE_SCHLUESSEL_ORDNER, 'schluesselbund-ersatz.json') : null);
const ersatzLesen = (d) => { try { return JSON.parse(readFileSync(d, 'utf8')); } catch { return {}; } };
const ersatzSchreiben = (d, o) => { mkdirSync(dirname(d), { recursive: true }); writeFileSync(`${d}.neu`, JSON.stringify(o), { mode: 0o600 }); chmodSync(`${d}.neu`, 0o600); renameSync(`${d}.neu`, d); };
const geheimPruefen = (dienst, konto) => {
  if (!/^[\w .:-]{1,80}$/.test(String(dienst ?? ''))) throw new Error('Schlüsselbund: Dienst ungültig');
  if (!konto || String(konto).length > 200 || /[\u0000-\u001f"\\]/.test(String(konto))) throw new Error('Schlüsselbund: Konto ungültig');
};
const securityLauf = (args, eingabe = null) => new Promise((ok) => {
  const k = spawn('/usr/bin/security', args, { stdio: ['pipe', 'pipe', 'pipe'] }); let aus = '', fehler = '';
  k.stdout.setEncoding('utf8').on('data', (d) => { aus += d; }); k.stderr.setEncoding('utf8').on('data', (d) => { fehler += d; }); k.on('error', (e) => ok({ code: -1, aus, fehler: e.message })); k.on('close', (code) => ok({ code, aus, fehler }));
  k.stdin.end(eingabe ?? '');
});
export async function geheimSetzen(dienst, konto, geheim) {
  geheimPruefen(dienst, konto);
  if (typeof geheim !== 'string' || !geheim || /[\u0000-\u001f]/.test(geheim) || geheim.length > 300) throw new Error('Schlüsselbund: Das Passwort ist leer oder enthält Steuerzeichen');
  const d = ersatzSchluessel(); if (d) { const o = ersatzLesen(d); o[`${dienst}\u0000${konto}`] = geheim; return ersatzSchreiben(d, o); }
  if (!istMac) throw new Error('Der Schlüsselbund ist nur am Mac eingebaut');
  const q = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const r = await securityLauf(['-i'], `add-generic-password -U -s ${q(dienst)} -a ${q(konto)} -l ${q(dienst)} -w ${q(geheim)}\n`);
  if (r.code !== 0 || /error|fehler/i.test(r.fehler)) throw new Error(`Schlüsselbund: Speichern gescheitert${r.fehler ? ` (${r.fehler.split('\n')[0].replace(geheim, '…').slice(0, 160)})` : ''}`);
}
export async function geheimLesen(dienst, konto) {
  geheimPruefen(dienst, konto);
  const d = ersatzSchluessel(); if (d) return ersatzLesen(d)[`${dienst}\u0000${konto}`] ?? null;
  if (!istMac) return null;
  const r = await securityLauf(['find-generic-password', '-s', dienst, '-a', konto, '-w']);
  return r.code === 0 ? r.aus.replace(/\n$/, '') : null;
}
export async function geheimWeg(dienst, konto) {
  geheimPruefen(dienst, konto);
  const d = ersatzSchluessel(); if (d) { const o = ersatzLesen(d); delete o[`${dienst}\u0000${konto}`]; return ersatzSchreiben(d, o); }
  if (istMac) await securityLauf(['delete-generic-password', '-s', dienst, '-a', konto]);
}

const endePipe = (pid) => `\\\\.\\pipe\\engine-ende-${pid}`;
export function endeHorchen(fn) {
  process.on('SIGTERM', () => fn('SIGTERM')); process.on('SIGINT', () => fn('SIGINT'));
  if (!istWin) return;
  const s = createServer((c) => { c.on('error', () => {}); c.destroy(); fn('SIGTERM'); });
  s.on('error', () => {}); s.listen(endePipe(process.pid)); s.unref();
}
export function hoeflichBeenden(pid, signal = 'SIGTERM', { hart: auchHart = true } = {}) {
  const hart = () => { if (istWin && !auchHart) return false; try { process.kill(pid, signal); return true; } catch { return false; } };
  if (!istWin) return Promise.resolve(hart());
  return new Promise((ok) => {
    const c = connect(endePipe(pid));
    c.on('connect', () => { c.destroy(); ok(true); });
    c.on('error', () => { hart(); ok(false); });
  });
}
