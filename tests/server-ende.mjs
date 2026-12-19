import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { baumBeenden, hoeflichBeenden } from '../werkzeuge/plattform.mjs';
export const serverBeenden = (k, ms = 6000, { baum = true } = {}) => new Promise((ok, nein) => {
  if (!k || k.exitCode !== null || k.signalCode) return ok();
  const uhr = setTimeout(() => nein(new Error('Testprozess endet nicht')), ms);
  k.once('close', () => { clearTimeout(uhr); ok(); });
  if (process.platform === 'win32') { if (baum) baumBeenden(k); else hoeflichBeenden(k.pid); }
  else k.kill();
});
export const chromeBeenden = (ch, ms = 5000) => new Promise((ok) => {
  if (!ch || ch.exitCode !== null || ch.signalCode) return ok();
  const uhr = setTimeout(ok, ms); ch.once('close', () => { clearTimeout(uhr); ok(); });
  if (process.platform === 'win32') baumBeenden(ch); else ch.kill();
});
export async function ordnerWeg(pfad, ms = 10000) {
  if (process.platform === 'win32') for (const o of ['agent', '.']) {
    let log = ''; try { log = readFileSync(join(pfad, o, 'dienst.log'), 'utf8'); } catch { }
    for (const m of log.matchAll(/Start, pid (\d+)/g)) await hoeflichBeenden(Number(m[1]), 'SIGTERM', { hart: false });
  }
  for (const bis = Date.now() + ms; ;) {
    try { rmSync(pfad, { recursive: true, force: true }); return; }
    catch (e) { if (Date.now() > bis || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; await new Promise((ok) => setTimeout(ok, 200)); }
  }
}

const jobParameter = ['-NoProfile', '-NonInteractive', '-File', join(import.meta.dirname, 'probenjob.ps1'), process.execPath];

export function pruefAufruf(argumente, env) {
  if (process.platform !== 'win32') return { programm: process.execPath, argumente, env };
  return { programm: 'powershell.exe', argumente: [...jobParameter, '-Prueflauf'],
    env: { ...env, PROBENJOB_ARGUMENTE: JSON.stringify(argumente) } };
}

export function probenServerStarten(skript, { cwd, env, schluessel = '' }) {
  if (schluessel) env = { ...env, ENGINE_FENSTER_LEITUNG: '1' };
  if (process.platform !== 'win32') {
    const server = spawn(process.execPath, [skript], { cwd, env, stdio: [schluessel ? 'pipe' : 'ignore', 'ignore', 'ignore'] });
    if (schluessel) { server.stdin.on('error', () => {}); server.stdin.end(`${schluessel}\n`); }
    return () => serverBeenden(server);
  }
  const job = spawn('powershell.exe', [...jobParameter, skript],
    { cwd, env, windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let fehler = '';
  job.stdin.on('error', (e) => { fehler += e.message; });
  job.stdin.write(`${schluessel}\n`);
  job.stderr.setEncoding('utf8').on('data', (text) => { fehler = (fehler + text).slice(-2000); });
  const ende = new Promise((ok) => {
    job.once('error', (e) => ok(e.message));
    job.once('close', (code) => ok(code === 0 ? null : `Probenjob endete mit ${code}: ${fehler}`));
  });
  return async () => {
    if (!job.stdin.writableEnded && !job.stdin.destroyed) {
      let pid = '';
      try {
        const log = readFileSync(join(env.ENGINE_AGENT_ORDNER, 'dienst.log'), 'utf8');
        pid = [...log.matchAll(/Start, pid (\d+)/g)].at(-1)?.[1] ?? '';
      } catch { }
      job.stdin.end(pid + '\n');
    }
    const meldung = await ende;
    if (meldung) throw new Error(meldung);
  };
}
