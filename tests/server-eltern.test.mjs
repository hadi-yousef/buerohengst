import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { connect } from 'node:net';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { projektKopie } from './projekt-kopie.mjs';
import { probenServerStarten, serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(50); } return false; }
const lebt = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const tmps = [], kinder = [];
test.after(async () => {
  for (const k of kinder) await serverBeenden(k);
  for (const pid of WAECHTER) assert.ok(await bis(() => !lebt(pid), 10000), 'Wächter nach Ende der Probe-App beendet');
  for (const t of tmps) rmSync(t, { recursive: true, force: true });
});
const WAECHTER = new Set();
function umgebung(t, port, mehr = {}) {
  const e = { ...process.env, PORT: String(port), ERSATZ_PROTOKOLL: join(t, 'claude.jsonl'), AGENT_MODEL: '',
    ENGINE_STAND_ORDNER: join(t, 'w'), ENGINE_PAPIERKORB: join(t, 'korb'), ENGINE_EINSTELLUNGEN: join(t, 'einstellungen.json'),
    ENGINE_NICHT_OEFFNEN: '1', ENGINE_LAGER_ORDNER: join(t, 'lager'), ENGINE_ASSETS_ORDNER: join(t, 'assets'), ENGINE_LERNEN_ORDNER: join(t, 'lernen'), ENGINE_AUFBAU_ORDNER: join(t, 'aufbauten'), AUFNAHMEN_ORDNER: join(t, 'aufnahmen'), ...mehr };
  delete e.ENGINE_CLAUDE_KONTO; return e;
}
const antwortet = (basis) => new Promise((ok) => { const r = request(`${basis}/api/engine`, { agent: false, timeout: 3000 }, (a) => { a.resume(); a.on('end', () => ok(a.statusCode === 200)); }); r.on('timeout', () => r.destroy()); r.on('error', () => ok(false)); r.end(); });

test('(1) App weg ohne SIGTERM: die Engine endet von selbst', { timeout: 30000 }, async () => {
  const t = mkdtempSync(join(tmpdir(), 'eltern-')); tmps.push(t);
  const port = await freierPort(), basis = `http://localhost:${port}`, pidDatei = join(t, 'waechter.pid');
  const app = spawn(process.execPath, ['-e', `
    const { spawn } = require('node:child_process'), { writeFileSync } = require('node:fs');
    const k = spawn(process.execPath, [${JSON.stringify(join(wurzel, 'server.mjs'))}], { cwd: ${JSON.stringify(wurzel)}, stdio: 'ignore', env: { ...JSON.parse(process.env.UMG), ENGINE_ELTERN: String(process.pid) } });
    writeFileSync(${JSON.stringify(pidDatei)}, String(k.pid)); setInterval(() => {}, 1000);`], { stdio: 'ignore', env: { ...process.env, UMG: JSON.stringify(umgebung(t, port)) } });
  kinder.push(app);
  assert.ok(await bis(() => existsSync(pidDatei) && antwortet(basis), 10000), 'Engine läuft');
  const waechter = Number(readFileSync(pidDatei, 'utf8')); WAECHTER.add(waechter);
  await warte(2500); assert.ok(lebt(waechter) && await antwortet(basis), 'mit App läuft die Engine weiter');
  app.kill('SIGKILL');
  assert.ok(await bis(() => !lebt(waechter), 10000), 'der Wächter endet von selbst');
  WAECHTER.delete(waechter);
  assert.equal(await antwortet(basis), false, 'der Web-Server ist weg');
});

test('(2) Probe-Server ohne App: bleibt, solange Anfragen kommen, und endet nach der Ruhe-Grenze ohne Anfrage', { timeout: 30000 }, async () => {
  const t = mkdtempSync(join(tmpdir(), 'probe-ruhe-')); tmps.push(t);
  const port = await freierPort(), basis = `http://localhost:${port}`;
  const k = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env: umgebung(t, port, { ENGINE_PROBE_RUHE_MS: '1500' }) }); kinder.push(k);
  assert.ok(await bis(() => antwortet(basis), 10000), 'Probe-Server läuft');
  let letzte = 0;
  for (let i = 0; i < 10; i++) { assert.ok(await antwortet(basis), `Anfrage ${i + 1}: noch da`); letzte = Date.now(); await warte(300); }
  assert.ok(await bis(() => k.exitCode !== null || k.signalCode !== null, 10000), 'ohne Anfragen endet er');
  const ms = Date.now() - letzte; assert.ok(ms >= 1400, `nicht vor der Grenze (${ms} ms nach der letzten Anfrage)`);
  assert.equal(await antwortet(basis), false);
});



test('(3) Auf dem Port aus engine.json (wie npm start) gilt keine Ruhe-Grenze', { timeout: 30000 }, async () => {
  const t = mkdtempSync(join(tmpdir(), 'probe-vorgabe-')); tmps.push(t);
  const port = await freierPort(), basis = `http://localhost:${port}`, p = join(t, 'projekt');
  projektKopie(wurzel, p);
  writeFileSync(join(p, 'engine.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')), port, bereiche: [] }));
  const k = mitHuelle([join(p, 'server.mjs')], { cwd: p, stdio: 'ignore', env: umgebung(t, port, { ENGINE_PROBE_RUHE_MS: '800' }) }); kinder.push(k);
  assert.ok(await bis(() => antwortet(basis), 10000), 'läuft');
  await warte(2500);
  assert.equal(k.exitCode, null, 'läuft weiter'); assert.ok(await antwortet(basis));
});

test('(4) Ausdrückliche Ruhe-Grenze auf dem Vorgabe-Port, mit offener Verbindung', { timeout: 60000 }, async () => {
  const t = mkdtempSync(join(tmpdir(), 'ruhe-explizit-')); tmps.push(t);
  const port = await freierPort(), basis = `http://localhost:${port}`, p = join(t, 'projekt');
  projektKopie(wurzel, p);
  writeFileSync(join(p, 'engine.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')), port, bereiche: [] }));
  const k = mitHuelle([join(p, 'server.mjs')], { cwd: p, stdio: 'ignore', env: umgebung(t, port, { ENGINE_RUHE_MS: '3000' }) }); kinder.push(k);
  assert.ok(await bis(() => antwortet(basis), 30000), 'Kopie des Servers antwortet');
  const socket = connect({ host: '127.0.0.1', port });
  try { await new Promise((ok, nein) => { socket.once('connect', ok); socket.once('error', nein); }); await warte(4500); assert.ok(await antwortet(basis), 'offene Verbindung hält den Server über die Ruhe-Grenze hinaus am Leben'); }
  finally { socket.destroy(); }
  assert.ok(await bis(() => k.exitCode !== null || k.signalCode !== null, 20000), 'nach Schließen und Ruhe endet er auch auf dem Vorgabe-Port');
});
