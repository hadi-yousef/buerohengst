import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freierPort } from './freier-port.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'modell-local-'));
const gesehen = [];
let zustand = 'ready';
const ersatz = createServer((req, res) => {
  let t = ''; req.on('data', (d) => { t += d; }); req.on('end', () => {
    gesehen.push({ pfad: req.url, methode: req.method, engine: req.headers['x-engine'], body: t ? JSON.parse(t) : null });
    const json = (o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/lokal/stand') return json({ modelle: [{ id: 'gemma-4-12b', zustand, pid: 4242, rssGB: 6.5 }, { id: 'anderes', zustand: 'ruht', pid: null, rssGB: null }] });
    if (req.url === '/lokal/entladen') { zustand = 'ruht'; return json({ ok: true, id: JSON.parse(t).id }); }
    if (req.url === '/v1/chat/completions') {
      if (JSON.parse(t).model === 'leerlauf') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const u = setInterval(() => res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: '\n'.repeat(50) } }] })}\n\n`), 5);
        res.on('close', () => { clearInterval(u); gesehen.push({ pfad: 'abgebrochen' }); });
        return;
      }
      if (JSON.parse(t).model !== 'gemma-4-12b') return json({ error: { message: 'Modell unbekannt', code: 'modell' } }, 404);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: 'assistant', content: 'Fertig.' } }] })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    json({ error: 'unbekannt' }, 404);
  });
});
const port = await freierPort(); await new Promise((r) => ersatz.listen(port, '127.0.0.1', r));
Object.assign(process.env, { ENGINE_MODELL_ADRESSE: `http://127.0.0.1:${port}/v1`, ENGINE_MODELL_ID: 'gemma-4-12b', ENGINE_BUEROHENGST_ORDNER: join(tmp, 'g') });
const M = await import('../werkzeuge/modell.mjs');
test.after(() => { ersatz.close(); rmSync(tmp, { recursive: true, force: true }); });
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

test('Anfrage nennt Engine und Modell, kein eigener Server', async () => {
  const a = await M.chat([{ role: 'user', content: 'Hallo' }], []);
  assert.equal(a.content, 'Fertig.');
  const c = gesehen.find((g) => g.pfad === '/v1/chat/completions');
  assert.equal(c.engine, 'Bürohengst', 'Kopf X-Engine mit Umlaut kommt an');
  assert.equal(c.body.model, 'gemma-4-12b');
  assert.equal(M.modellZustand().pid === null || M.modellZustand().pid === 4242, true, 'nie ein eigener Prozess');
});

test('Stand des Modells aus der Local Engine', async () => {
  M.modellZustand(); await warte(300);
  const z = M.modellZustand();
  assert.equal(z.extern, true); assert.equal(z.lokal, true);
  assert.equal(z.geladen, true); assert.equal(z.pid, 4242); assert.equal(z.speicherGB, 6.5);
  assert.ok(gesehen.some((g) => g.pfad === '/lokal/stand' && g.engine === 'Bürohengst'));
});

test('„Modell entladen“ bittet die Local Engine, nur dieses Modell', async () => {
  assert.deepEqual(await M.entladen(), { ok: true });
  const e = gesehen.find((g) => g.pfad === '/lokal/entladen');
  assert.equal(e.methode, 'POST'); assert.deepEqual(e.body, { id: 'gemma-4-12b' }); assert.equal(e.engine, 'Bürohengst');
  M.modellZustand(); await warte(300);
  assert.equal(M.modellZustand().geladen, false, 'danach nicht mehr geladen');
});

test('Absage der Local Engine kommt als Fehler des Modells an', async () => {
  process.env.ENGINE_MODELL_ID = 'gibt-es-nicht';
  try { await assert.rejects(M.chat([{ role: 'user', content: 'Hallo' }], []), /Modell unbekannt/); } finally { process.env.ENGINE_MODELL_ID = 'gemma-4-12b'; }
});

test('Zweite Runde nach einer Pause wartet nicht auf eine alte Verbindung (F-110)', async () => {
  await M.chat([{ role: 'user', content: 'Hallo' }], []);
  await warte(1000);
  const t = performance.now();
  const a = await M.chat([{ role: 'user', content: 'Hallo' }], []);
  const ms = performance.now() - t;
  assert.equal(a.content, 'Fertig.');
  assert.ok(ms < 500, `zweite Runde brauchte ${Math.round(ms)} ms (Grenze 500 ms; mit wiederverwendeter Verbindung 1000 bis 2000 ms)`);
});

test('Leerlauf: Runde endet, Verbindung wird abgebrochen', async () => {
  process.env.ENGINE_MODELL_ID = 'leerlauf';
  try {
    const a = await M.chat([{ role: 'user', content: 'Hallo' }], []);
    assert.equal(a.leerlauf, true); assert.equal(a.content, '');
  } finally { process.env.ENGINE_MODELL_ID = 'gemma-4-12b'; }
  await warte(200);
  assert.ok(gesehen.some((g) => g.pfad === 'abgebrochen'), 'Server merkt den Abbruch und hört auf zu rechnen');
  const b = await M.chat([{ role: 'user', content: 'Hallo' }], []);
  assert.equal(b.content, 'Fertig.', 'danach geht es normal weiter');
});
