import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bremse } from '../werkzeuge/bremse.mjs';
import { freierPort } from './freier-port.mjs';
import { projektKopie } from './projekt-kopie.mjs';

const wurzel = join(import.meta.dirname, '..'), T = mkdtempSync(join(tmpdir(), 'bremse-')), offen = [];
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
test.after(async () => { for (const s of offen) { if (s.exitCode === null) { s.kill(); await new Promise((ok) => { s.once('exit', ok); setTimeout(ok, 5000); }); } } await warte(500); rmSync(T, { recursive: true, force: true }); });

function umgebung(t, port, mehr = {}) {
  const e = { ...process.env, PORT: String(port), ENGINE_STAND_ORDNER: join(t, 'w'), ENGINE_PAPIERKORB: join(t, 'korb'),
    ENGINE_EINSTELLUNGEN: join(t, 'einstellungen.json'), ENGINE_LAGER_ORDNER: join(t, 'lager'), ENGINE_ASSETS_ORDNER: join(t, 'assets'),
    ENGINE_LERNEN_ORDNER: join(t, 'lernen'), ENGINE_NOTIZBUECHER_ORDNER: join(t, 'nb'), ENGINE_AUFBAU_ORDNER: join(t, 'aufbauten'), ENGINE_ABLAGE_ORDNER: join(t, 'ablage'), AUFNAHMEN_ORDNER: join(t, 'aufnahmen'),
    ENGINE_BUEROHENGST: 'aus', ENGINE_BUEROHENGST_ORDNER: join(t, 'buerohengst'), ENGINE_SCHLUESSEL_ORDNER: join(t, 'schluessel'), ENGINE_DOWNLOADS_ORDNER: join(t, 'downloads'),
    ENGINE_NICHT_OEFFNEN: '1', ...mehr };
  delete e.ENGINE_CLAUDE_KONTO; return e;
}

test('Bremse: die ersten Starts gehen sofort, dann wächst die Pause bis zur Grenze, das Fenster gleitet', () => {
  const b = bremse({ fenster: 600e3, frei: 3, basis: 1000, max: 60e3 });
  assert.deepEqual([0, 1, 2].map((i) => b.start(i)), [0, 0, 0], 'drei freie Starts');
  assert.deepEqual([3, 4, 5, 6, 7, 8, 9, 10].map((i) => b.start(i)), [1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000], 'Pause verdoppelt sich, Grenze 60 s');
  assert.equal(b.zahl(11), 11);
  const c = bremse({ frei: 3, basis: 1000, max: 60e3 }), pausen = [0, 1, 2, 3, 4, 5].map((i) => c.start(i * 11e3));
  assert.deepEqual(pausen, [0, 0, 0, 1000, 2000, 4000]);
  assert.equal(c.start(5 * 11e3 + 601e3), 0); assert.equal(c.zahl(5 * 11e3 + 601e3), 1);
  b.zuruecksetzen(); assert.equal(b.zahl(), 0);
});


test('Wächter: der Web-Server kommt nach einem Absturz wieder, die Pausen wachsen nach drei schnellen Neustarts', { timeout: 90000 }, async () => {
  const t = join(T, 'web'), port = await freierPort(), basis = `http://localhost:${port}`;
  const srv = spawn(process.execPath, [join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: ['ignore', 'ignore', 'pipe'], env: umgebung(t, port) });
  offen.push(srv); let meldungen = ''; srv.stderr.on('data', (d) => { meldungen = (meldungen + d).slice(-8000); });
  const pid = async () => { try { return (await (await fetch(`${basis}/api/app/neustart`, { signal: AbortSignal.timeout(1500) })).json()).web?.pid ?? null; } catch { return null; } };
  const bisPid = async (nicht, ms) => { const a = Date.now(); while (Date.now() - a < ms) { const p = await pid(); if (p && p !== nicht) return { p, ms: Date.now() - a }; await warte(50); } return null; };
  const erster = await bisPid(null, 15000); assert.ok(erster, 'Web-Server läuft');
  let aktuell = erster.p; const dauer = [];
  for (let i = 0; i < 5; i++) {
    process.kill(aktuell, 'SIGKILL');
    const n = await bisPid(aktuell, 30000); assert.ok(n, `Neustart ${i + 1}: der Web-Server kommt wieder`);
    dauer.push(n.ms); aktuell = n.p;
  }
  assert.ok(dauer[3] >= 1000 && dauer[4] >= 2000, `Pausen wachsen: ${dauer.join(', ')} ms`);
  assert.match(meldungen, /Neustart-Bremse: 5 Starts des Web-Servers in 10 Minuten, der nächste in 2 s/, 'die Bremse sagt es im Protokoll');
});
