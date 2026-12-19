import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freierPort } from './freier-port.mjs';
import { ordnerWeg, serverBeenden } from './server-ende.mjs';

const wurzel = join(import.meta.dirname, '..');

test('engine.json sperrt Bürohengsts Ordner unter ausgabe/', () => {
  assert.ok(JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).datei?.gesperrt?.includes('buerohengst'));
});

test('Dateiserver (F-116): Gespräche, Einstellungen und Bürohengsts Protokoll gibt es nicht, Anhänge und Entwürfe schon', { timeout: 90000 }, async () => {
  const T = mkdtempSync(join(realpathSync(tmpdir()), 'f116-')), daten = join(T, 'daten'), aus = join(daten, 'ausgabe');
  const schreib = (rel, t = 'erfunden') => { mkdirSync(join(aus, rel, '..'), { recursive: true }); writeFileSync(join(aus, rel), t); };
  schreib('agent/g1.json', '{"verlauf":[{"text":"erfunden"}]}'); schreib('agent/g1.jsonl'); schreib('agent/dienst.log'); schreib('einstellungen.json', '{}');
  schreib('buerohengst/protokoll.jsonl'); schreib('buerohengst/modell.log'); schreib('buerohengst/einstellung.json');
  schreib('agent/anhaenge/bild.png'); schreib('app-vorschau/entwurf.png');
  const port = await freierPort(), basis = `http://127.0.0.1:${port}`;
  const env = { ...process.env, PORT: String(port), ENGINE_DATEN: daten, ENGINE_KEIN_UMZUG: '1', ENGINE_BUEROHENGST: 'aus', ENGINE_NICHT_OEFFNEN: '1', ENGINE_SCHLUESSEL_ORDNER: join(T, 'schluessel'),
    ENGINE_DOWNLOADS_ORDNER: join(T, 'downloads'),
    };
  for (const k of Object.keys(env)) if (/^ENGINE_[A-Z_]*(ORDNER|EINSTELLUNGEN|PAPIERKORB|HAKEN)$/.test(k) && !/^ENGINE_(SCHLUESSEL|DOWNLOADS)_ORDNER$/.test(k) || k === 'AUFNAHMEN_ORDNER') delete env[k];
  const s = spawn(process.execPath, [join(wurzel, 'server.mjs')], { cwd: wurzel, env, stdio: 'ignore' });
  try {
    let da = false; for (let i = 0; i < 300 && !da; i++) { try { da = (await fetch(`${basis}/api/engine`, { headers: { connection: 'close' } })).ok; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    assert.ok(da, 'Server antwortet');
    const code = async (rel) => (await fetch(`${basis}/datei/ausgabe/${rel}`, { headers: { connection: 'close' } })).status;
    for (const rel of ['agent/g1.json', 'agent/G1.JSON', 'agent/g1.jsonl', 'agent%2Fg1.json', './agent/g1.json', 'agent/dienst.log', 'einstellungen.json',
      'buerohengst/protokoll.jsonl', 'Buerohengst/modell.log', 'buerohengst%2Feinstellung.json']) assert.equal(await code(rel), 404, `gesperrt: ${rel}`);
    for (const rel of ['agent/anhaenge/bild.png', 'app-vorschau/entwurf.png']) assert.equal(await code(rel), 200, `lesbar: ${rel}`);
  } finally { await serverBeenden(s); await ordnerWeg(T); }
});
