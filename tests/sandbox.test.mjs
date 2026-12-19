import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { probeServer } from './probe-server.mjs';
import { serverBeenden } from './server-ende.mjs';

test('Datenordner: HTML, SVG und XML mit Sandbox; Oberfläche ohne; Anfrage ohne Herkunft wird abgewiesen', { timeout: 60000 }, async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'sandbox-')), w = join(tmp, 'werkstatt', 'probe');
  mkdirSync(w, { recursive: true });
  const skript = "<script>fetch('/api/app/post/uebliche',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})</script>";
  writeFileSync(join(w, 'anhang.html'), `<html><body>Rechnung${skript}</body></html>`);
  writeFileSync(join(w, 'bild.svg'), `<svg xmlns="http://www.w3.org/2000/svg">${skript}</svg>`);
  writeFileSync(join(w, 'daten.xml'), '<a>1</a>');
  writeFileSync(join(w, 'foto.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const { basis, server } = await probeServer(tmp);
  try {
    for (const d of ['anhang.html', 'bild.svg', 'daten.xml']) {
      const r = await fetch(`${basis}/datei/werkstatt/probe/${d}`); assert.equal(r.status, 200, d);
      assert.equal(r.headers.get('content-security-policy'), 'sandbox', `${d} läuft in der Sandbox`);
    }
    assert.equal((await fetch(`${basis}/datei/werkstatt/probe/foto.png`)).headers.get('content-security-policy'), null, 'Bilder brauchen keine');
    const app = await fetch(`${basis}/app/index.html`); assert.equal(app.status, 200); assert.equal(app.headers.get('content-security-policy'), null, 'die Oberfläche läuft normal');
    const r = await fetch(`${basis}/api/app/post/uebliche`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'null' }, body: '{}' });
    assert.equal(r.status, 403, 'POST ohne eigene Herkunft wird abgewiesen');
  } finally { await serverBeenden(server); rmSync(tmp, { recursive: true, force: true }); }
});
