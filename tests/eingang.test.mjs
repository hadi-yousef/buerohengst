import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createConnection } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeServer } from './probe-server.mjs';
import { serverBeenden } from './server-ende.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), doks = join(wurzel, 'tests', 'beispiele', 'dokumente');
const tmp = mkdtempSync(join(tmpdir(), 'eingang-')), ablage = join(tmp, 'ablage'), korb = join(ablage, 'Eingangskorb');
mkdirSync(korb, { recursive: true });
Object.assign(process.env, { ENGINE_ABLAGE_ORDNER: ablage, ENGINE_HEUTE: '2026-11-12', ENGINE_NICHT_OEFFNEN: '1' });
const P = await import('../werkzeuge/post.mjs');
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const lies = (n) => readFileSync(join(doks, n));
const imKorb = () => readdirSync(korb).sort();
const sha = (b) => createHash('sha256').update(b).digest('hex');
const fehler = (f, code, muster) => assert.throws(f, (e) => e.code === code && muster.test(e.message), `Code ${code} und ${muster}`);

test('Arten, die Bürohengst liest, kommen in den Eingangskorb; Bürohengst sieht sie; nichts bleibt halb geschrieben liegen', () => {
  const dateien = ['Rechnung Druckerei.pdf', 'Brief Finanzamt.png', 'IMG_20261111_174512.jpg', 'Paket wartet.eml', 'Mahnung Mobilfunk.docx', 'Elternabend.txt'];
  for (const n of dateien) {
    const r = P.eingangAblegen({ name: n, daten: lies(n) });
    assert.deepEqual([r.ok, r.doppelt, r.ordner, r.id, r.bytes, r.sha256], [true, false, 'Eingangskorb', n, lies(n).length, sha(lies(n))], n);
    assert.deepEqual(readFileSync(join(korb, n)), lies(n), 'Inhalt unverändert');
  }
  assert.deepEqual(imKorb(), [...dateien].sort());
  assert.ok(!imKorb().some((n) => n.startsWith('.')), 'keine Zwischendatei bleibt liegen');
  const lose = P.loseDateien().filter((l) => l.ordner === 'Eingangskorb').map((l) => l.id).sort();
  assert.deepEqual(lose, [...dateien].sort(), 'Bürohengst findet sie als neue Post');
});

test('Doppeltes: gleiche SHA-256 wie eine lose Datei oder ein gelesenes Schriftstück wird gemeldet, nicht noch einmal abgelegt', () => {
  const vorher = imKorb().length, b = lies('Rechnung Druckerei.pdf');
  const r = P.eingangAblegen({ name: 'Anderer Name.pdf', daten: b });
  assert.deepEqual([r.ok, r.doppelt, r.ordner, r.id], [true, true, 'Eingangskorb', 'Rechnung Druckerei.pdf']);
  assert.equal(imKorb().length, vorher, 'keine zweite Datei');
  const neu = Buffer.from('%PDF-1.4\n% erfundenes Schriftstück für den Test\n%%EOF\n');
  mkdirSync(join(ablage, 'Rechnungen', '2026-11-01 Probe'), { recursive: true });
  writeFileSync(join(ablage, 'Rechnungen', '2026-11-01 Probe', 'posten.json'), JSON.stringify({ titel: 'Probe', stand: 'gelesen', datei: 'Probe.pdf', sha256: sha(neu) }));
  writeFileSync(join(ablage, 'Rechnungen', '2026-11-01 Probe', 'Probe.pdf'), neu);
  const g = P.eingangAblegen({ name: 'Nochmal.pdf', daten: neu });
  assert.deepEqual([g.doppelt, g.ordner, g.id], [true, 'Rechnungen', '2026-11-01 Probe']);
  assert.equal(imKorb().length, vorher);
  const protokoll = readFileSync(join(ablage, '.protokoll.jsonl'), 'utf8');
  assert.match(protokoll, /"was":"eingang-doppelt"/); assert.ok(!protokoll.includes('erfundenes Schriftstück'), 'das Protokoll hält keine Inhalte fest');
});

test('Name wird gesäubert, liegt immer direkt im Eingangskorb, gleicher Name mit anderem Inhalt bekommt eine Nummer', () => {
  const pdf = (t) => Buffer.from(`%PDF-1.4\n% ${t}\n%%EOF\n`);
  const fall = [['../../etc/Eins.pdf', 'Eins.pdf'], ['Rechnung: Mai.pdf', 'Rechnung- Mai.pdf'], ['.versteckt.pdf', 'versteckt.pdf'], ['C:\\Users\\x\\Zwei.pdf', 'Zwei.pdf'], ['  Drei.pdf  ', 'Drei.pdf'], ['Vier\u0007Fünf.pdf', 'Vier-Fünf.pdf']];
  for (const [rein, soll] of fall) assert.equal(P.eingangAblegen({ name: rein, daten: pdf(rein) }).id, soll, rein);
  assert.equal(P.eingangAblegen({ name: 'Eins.pdf', daten: pdf('anderer Inhalt') }).id, 'Eins 2.pdf');
  const lang = P.eingangAblegen({ name: `${'A'.repeat(300)}.pdf`, daten: pdf('lang') }).id;
  assert.ok(lang.length <= 120 && lang.endsWith('.pdf'), 'lang gekürzt, Endung bleibt');
  assert.deepEqual(readdirSync(ablage).filter((n) => !n.startsWith('.')).sort(), ['Eingangskorb', 'Rechnungen'], 'außerhalb des Eingangskorbs entsteht nichts');
  assert.ok(!existsSync(join(tmp, 'etc')) && !existsSync(join(ablage, 'etc')), 'der Pfad „../../etc“ führt nirgends hin');
});

test('Programme und Skripte nie, auch nicht als Zwischenendung oder mit PDF-Namen', () => {
  const b = Buffer.from('MZ\u0090\u0000programm');
  for (const n of ['Rechnung.exe', 'Rechnung.pdf.exe', 'Rechnung.exe.pdf', 'Skript.sh', 'Skript.js', 'App.dmg', 'Makro.docm', 'Start.command', 'Foto.jpg.scr']) fehler(() => P.eingangAblegen({ name: n, daten: b }), 400, /Programme und Skripte/);
  assert.equal(P.eingangAblegen({ name: 'Scan 12.11.2026.pdf', daten: Buffer.from('%PDF-1.4\n% Punkte im Namen sind harmlos\n') }).id, 'Scan 12.11.2026.pdf');
});

test('Nur lesbare Arten; der Inhalt muss zur Endung passen; leer und zu groß werden abgewiesen', () => {
  fehler(() => P.eingangAblegen({ name: 'Archiv.zip', daten: Buffer.from('PK\u0003\u0004') }), 400, /liest Bürohengst nicht/);
  fehler(() => P.eingangAblegen({ name: 'Ohne Endung', daten: Buffer.from('text') }), 400, /liest Bürohengst nicht/);
  fehler(() => P.eingangAblegen({ name: 'Falsch.pdf', daten: Buffer.from('MZ\u0090\u0000programm') }), 400, /passt nicht zur Endung/);
  fehler(() => P.eingangAblegen({ name: 'Falsch.png', daten: lies('Rechnung Druckerei.pdf') }), 400, /passt nicht zur Endung/);
  fehler(() => P.eingangAblegen({ name: 'Falsch.jpg', daten: lies('Brief Finanzamt.png') }), 400, /passt nicht zur Endung/);
  fehler(() => P.eingangAblegen({ name: 'Falsch.txt', daten: Buffer.from([65, 0, 66, 0]) }), 400, /passt nicht zur Endung/);
  fehler(() => P.eingangAblegen({ name: 'Leer.pdf', daten: Buffer.alloc(0) }), 400, /leer/);
  process.env.ENGINE_EINGANG_MAX = '1000';
  try {
    fehler(() => P.eingangAblegen({ name: 'Gross.txt', daten: Buffer.alloc(1001, 65) }), 413, /zu groß \(höchstens 0 MB\)/);
    assert.equal(P.eingangAblegen({ name: 'Genau.txt', daten: Buffer.alloc(1000, 66) }).id, 'Genau.txt', 'genau an der Grenze geht');
  } finally { delete process.env.ENGINE_EINGANG_MAX; }
  assert.ok(!imKorb().some((n) => /^(Archiv|Ohne|Falsch|Leer|Gross)/.test(n)), 'nichts davon liegt im Korb');
});

test('Fehlt der Name oder die Endung, hilft der Dateityp (Kurzbefehle schicken oft keinen Namen)', () => {
  const pdf = lies('Rechnung Druckerei.pdf'), jpg = lies('IMG_20261111_174512.jpg');
  assert.match(P.eingangName(null, 'application/pdf'), /^Eingang \d{4}-\d{2}-\d{2} \d{4}\.pdf$/);
  assert.equal(P.eingangName('Scan', 'image/jpeg; charset=binary'), 'Scan.jpg');
  assert.equal(P.eingangName('Scan.pdf', 'image/jpeg'), 'Scan.pdf', 'eine lesbare Endung bleibt');
  assert.equal(P.eingangName('Scan', 'application/octet-stream'), 'Scan');
  assert.equal(P.eingangAblegen({ name: 'Ohne Namen', typ: 'application/pdf', daten: Buffer.concat([pdf, Buffer.from('\n% anders\n')]) }).id, 'Ohne Namen.pdf');
  assert.equal(P.eingangAblegen({ name: '', typ: 'image/jpeg', daten: Buffer.concat([jpg, Buffer.from([0])]) }).id.slice(-4), '.jpg');
});

test('Protokoll: Eingang steht mit Namen und Größe darin, ohne Inhalt', () => {
  const z = readFileSync(join(ablage, '.protokoll.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.was === 'eingang');
  assert.ok(z.length >= 6); assert.deepEqual([z[0].wer, z[0].ordner, z[0].id], ['Eingang', 'Eingangskorb', 'Rechnung Druckerei.pdf']); assert.ok(z[0].bytes > 0);
});

test('Server: POST /api/app/post/eingang nimmt die Datei, nur von hier, Name aus Adresse oder Kopfzeile, Doppeltes wird gemeldet, zu große schon am Kopf abgewiesen', async () => {
  const t2 = mkdtempSync(join(tmpdir(), 'eingang-srv-')), { port, basis, server } = await probeServer(t2);
  const pdf = (t) => Buffer.from(`%PDF-1.4\n% ${t}\n%%EOF\n`);
  const senden = (pfad, body, kopf = {}) => fetch(basis + pfad, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', ...kopf }, body });
  try {
    const a = await senden('/api/app/post/eingang?name=Kurzbefehl.pdf', pdf('eins'));
    assert.equal(a.status, 200); const aj = await a.json();
    assert.deepEqual([aj.ok, aj.doppelt, aj.ordner, aj.id], [true, false, 'Eingangskorb', 'Kurzbefehl.pdf']);
    assert.deepEqual(readFileSync(join(t2, 'ablage', 'Eingangskorb', 'Kurzbefehl.pdf')), pdf('eins'));
    const k = await (await senden('/api/app/post/eingang', pdf('zwei'), { 'X-Dateiname': 'K%C3%BCndigung%20Fitness.pdf' })).json();
    assert.equal(k.id, 'Kündigung Fitness.pdf', 'Name aus der Kopfzeile X-Dateiname (prozentkodiert)');
    const d = await (await senden('/api/app/post/eingang?name=Nochmal.pdf', pdf('eins'))).json();
    assert.deepEqual([d.doppelt, d.id], [true, 'Kurzbefehl.pdf']);
    const t = await (await senden('/api/app/post/eingang?name=Ohne', pdf('drei'), { 'Content-Type': 'application/pdf' })).json();
    assert.equal(t.id, 'Ohne.pdf', 'Dateityp ergänzt die Endung');
    const e = await senden('/api/app/post/eingang?name=Virus.exe', Buffer.from('MZ')); assert.equal(e.status, 400); assert.match((await e.json()).fehler, /Programme/);
    assert.equal((await senden('/api/app/post/eingang?name=Leer.pdf', Buffer.alloc(0))).status, 400);
    assert.equal((await senden('/api/app/post/eingang?name=Fremd.pdf', pdf('fremd'), { Origin: 'https://fremd.example' })).status, 403, 'keine fremde Webseite');
    assert.equal((await senden('/api/app/post/eingang?name=Fremd.pdf', pdf('fremd'), { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.ok(!existsSync(join(t2, 'ablage', 'Eingangskorb', 'Fremd.pdf')));
    assert.equal((await fetch(`${basis}/api/app/post/eingang`)).status, 404, 'GET gibt es nicht');
    const antwort = await new Promise((ok) => { const s = createConnection(port, '127.0.0.1', () => s.write(`POST /api/app/post/eingang?name=Riesig.pdf HTTP/1.1\r\nHost: localhost:${port}\r\nContent-Length: 99999999\r\n\r\n`)); let t3 = ''; s.on('data', (x) => { t3 += x; if (t3.includes('\r\n\r\n')) { ok(t3); s.destroy(); } }); s.on('error', () => ok(t3)); });
    assert.match(antwort, /^HTTP\/1\.1 413/);
    assert.ok(!existsSync(join(t2, 'ablage', 'Eingangskorb', 'Riesig.pdf')));
    assert.deepEqual(readdirSync(join(t2, 'ablage', 'Eingangskorb')).sort(), ['Kurzbefehl.pdf', 'Kündigung Fitness.pdf', 'Ohne.pdf']);
    const post = await (await fetch(`${basis}/api/app/post`)).json();
    assert.equal(post.posten.filter((p) => p.ordner === 'Eingangskorb').length, 3, 'in der Post sichtbar');
  } finally { await serverBeenden(server); rmSync(t2, { recursive: true, force: true }); }
});
