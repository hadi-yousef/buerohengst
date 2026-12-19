import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { probeServer } from '../probe-server.mjs';
import { ordnerWeg, serverBeenden } from '../server-ende.mjs';

test('Post, Tabellen und Quellen im abgeschirmten Probelauf', async t => {
  const tmp = mkdtempSync(join(tmpdir(), 'buero-post-'));
  const { basis, server } = await probeServer(tmp, { ENGINE_BUEROHENGST: 'an' });
  t.after(async () => { await serverBeenden(server); await ordnerWeg(tmp); });
  async function pruefe(pfad, bedingung, was, optionen) {
    const antwort = await fetch(basis + pfad, optionen);
    assert.ok(await bedingung(antwort), was);
  }
  await pruefe('/api/app/post', async (r) => { const d = await r.json(); return r.ok && d.eingerichtet === false && Array.isArray(d.ordner); }, 'Post (Ablage)');
  await pruefe('/api/app/post/uebliche', async (r) => r.status === 403, 'fremde Seite darf keine Ordner anlegen', { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/json' }, body: '{}' });
  await pruefe('/api/app/post/hinzufuegen?ordner=Eingangskorb&name=x.pdf', async (r) => r.status === 403, 'fremde Seite darf keine Datei in die Ablage legen', { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/octet-stream' }, body: 'x' });
  await pruefe('/datei/post/..%2F..%2Fengine.json/x', async (r) => r.status === 404, 'Dateiserver bleibt in der Ablage');
  await pruefe('/app/bereiche/post.js', async (r) => r.ok, 'Bereich Post');
  await pruefe('/api/app/buerohengst', async (r) => { const d = await r.json(); return r.ok && d.gestartet === false && 'selbst' in d && !!d.modell?.name; }, 'Bürohengst (Stand, im Probelauf aus)');
  await pruefe('/api/app/tabellen?art=rechnungen', async (r) => { const d = await r.json(); return r.ok && Array.isArray(d.zeilen) && Array.isArray(d.summen); }, 'Tabellen (Rechnungen)');
  await pruefe('/api/app/tabellen/zahlen', async (r) => r.ok && 'rechnungen' in (await r.json()), 'Tabellen (Zahlen für die Leiste)');
  await pruefe('/api/app/quellen', async (r) => { const d = await r.json(); return r.ok && d.quellen?.length === 3 && d.quellen.map((q) => q.id).join() === 'gmail,icloud,ordner' && d.quellen.every((q) => !q.verbunden); }, 'Quellen (Gmail, iCloud-Mail, Ordner)');
  await pruefe('/api/app/post/kalender.ics', async (r) => r.ok && /^text\/calendar/.test(r.headers.get('content-type') ?? '') && (await r.text()).startsWith('BEGIN:VCALENDAR\r\n'), 'Kalender zum Abonnieren');
  await pruefe('/api/app/post/eingang?name=Fremd.pdf', async (r) => r.status === 403, 'fremde Seite darf nichts in den Eingang legen', { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/pdf' }, body: '%PDF-1.4' });
  await pruefe('/api/app/buerohengst/lesen', async (r) => r.status === 403, 'fremde Seite darf Bürohengst nicht anstoßen', { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/json' }, body: '{}' });
  await pruefe('/api/app/quellen/verbinden', async (r) => r.status === 403, 'fremde Seite darf keine Quelle verbinden', { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/json' }, body: '{"art":"gmail"}' });
  await pruefe('/api/app/tabellen/sichern', async (r) => r.status === 403, 'fremde Seite darf keine Tabelle sichern', { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/json' }, body: '{}' });
});
