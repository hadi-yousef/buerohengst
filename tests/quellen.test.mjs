import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BENUTZER, PASSWORT, ersatz, imapDatum, mail } from './ersatz-imap.mjs';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'quellen-')), ablage = join(tmp, 'ablage');
mkdirSync(join(ablage, 'Eingangskorb'), { recursive: true });
const imap = await ersatz({
  ordner: { INBOX: { uidNext: 8, mails: [mail(5, imapDatum(45, '10:00:00', '+0200')), mail(6, imapDatum(3, '08:30:00', '+0100')), mail(7, imapDatum(1, '18:45:10', '-0500'))] } },
});
Object.assign(process.env, { ENGINE_ABLAGE_ORDNER: ablage, ENGINE_BUEROHENGST_ORDNER: join(tmp, 'g'), ENGINE_SCHLUESSEL_ORDNER: join(tmp, 'schluessel'), ENGINE_NICHT_OEFFNEN: '1',
  ENGINE_IMAP_HOST: '127.0.0.1', ENGINE_IMAP_PORT: String(imap.port), ENGINE_IMAP_TLS: 'aus' });
const PL = await import('../werkzeuge/plattform.mjs');
const Q = await import('../werkzeuge/quellen.mjs');
const P = await import('../werkzeuge/post.mjs');
test.after(async () => { await imap.ende(); rmSync(tmp, { recursive: true, force: true }); });

test('Schlüsselbund (Ersatz): setzen, lesen, überschreiben, weg; Datei 0600; Eingaben geprüft', async (t) => {
  assert.equal(await PL.geheimLesen('Buerohengst Gmail', 'probe@example.com'), null);
  await PL.geheimSetzen('Buerohengst Gmail', 'probe@example.com', 'abcd efgh "x" \\y');
  assert.equal(await PL.geheimLesen('Buerohengst Gmail', 'probe@example.com'), 'abcd efgh "x" \\y');
  await PL.geheimSetzen('Buerohengst Gmail', 'probe@example.com', 'neu');
  assert.equal(await PL.geheimLesen('Buerohengst Gmail', 'probe@example.com'), 'neu');
  await t.test('POSIX-Dateirechte 0600', { skip: process.platform === 'win32' && 'Windows verwendet ACLs statt POSIX-Dateirechten' }, () => { assert.equal(statSync(join(tmp, 'schluessel', 'schluesselbund-ersatz.json')).mode & 0o777, 0o600); });
  await PL.geheimWeg('Buerohengst Gmail', 'probe@example.com'); assert.equal(await PL.geheimLesen('Buerohengst Gmail', 'probe@example.com'), null);
  await assert.rejects(PL.geheimSetzen('böse/dienst', 'a', 'b'), /Dienst ungültig/);
  await assert.rejects(PL.geheimSetzen('Dienst', 'a"b', 'c'), /Konto ungültig/);
  await assert.rejects(PL.geheimSetzen('Dienst', 'a', 'zeile\nzwei'), /Steuerzeichen/);
});

test('Gmail: prüfen, verbinden (Passwort nur im Schlüsselbund), abholen in den Eingangskorb, nichts doppelt, trennen', async () => {
  await assert.rejects(Q.pruefen({ art: 'gmail', adresse: BENUTZER, passwort: 'falsch' }), /Anmeldung abgelehnt/);
  await assert.rejects(Q.pruefen({ art: 'gmail', adresse: 'keine-adresse', passwort: PASSWORT }), /Mail-Adresse/);
  assert.deepEqual(await Q.pruefen({ art: 'gmail', adresse: BENUTZER, passwort: PASSWORT }), { ok: true, ordner: ['INBOX'] });
  const v = await Q.verbinden({ art: 'gmail', adresse: BENUTZER, passwort: PASSWORT, ordner: ['INBOX', 'Gibt es nicht'], abholen: 'knopf' });
  assert.deepEqual(v.ordner, ['INBOX'], 'nur Ordner, die es gibt');
  const datei = readFileSync(join(tmp, 'g', 'quellen.json'), 'utf8');
  assert.ok(!datei.includes(PASSWORT), 'das Passwort steht in keiner Datei der Engine');
  assert.equal(await PL.geheimLesen('Buerohengst Gmail', BENUTZER), PASSWORT);
  const r = await Q.holen('gmail');
  assert.equal(r.neu, 2, 'beim ersten Mal nur die letzten 14 Tage (UID 6 und 7, nicht UID 5 vom 1. Oktober)');
  const eml = readdirSync(join(ablage, 'Eingangskorb')).filter((f) => f.endsWith('.eml')).sort();
  assert.equal(eml.length, 2); assert.match(eml[0], /^\d{4}-\d{2}-\d{2} \d{4} Mail 6\.eml$/);
  assert.equal(Q.kontoVon(eml[0]), 'gmail');
  assert.equal((await Q.holen('gmail')).neu, 0, 'beim zweiten Mal nur Neues');
  assert.ok(!imap.mitschrift.some((z) => /^(SELECT|STORE|UID STORE|COPY|MOVE|EXPUNGE|APPEND|DELETE)\b/i.test(z)), 'nur lesende Befehle');
  const q = P.ablageLesen().quellen.find((x) => x.id === 'gmail');
  assert.deepEqual([q.verbunden, q.adresse, q.abholen], [true, BENUTZER, 'knopf']);
  await Q.trennen({ art: 'gmail' });
  assert.equal(await PL.geheimLesen('Buerohengst Gmail', BENUTZER), null, 'Passwort aus dem Schlüsselbund');
  assert.equal(P.ablageLesen().quellen.find((x) => x.id === 'gmail').verbunden, false);
  assert.equal(readdirSync(join(ablage, 'Eingangskorb')).filter((f) => f.endsWith('.eml')).length, 2, 'abgeholte Mails bleiben');
  await assert.rejects(Q.holen('gmail'), /nicht verbunden/);
});

test('Server: Quellen über die Schnittstelle, steuern nur von der eigenen Seite, nie ein Passwort in der Antwort', async () => {
  const port = await freierPort(), basis = `http://localhost:${port}`;
  const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env: { ...process.env, PORT: String(port),
    ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'),
    ENGINE_LERNEN_ORDNER: join(tmp, 'lernen'), ENGINE_AUFBAU_ORDNER: join(tmp, 'aufbauten'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_PAPIERKORB: join(tmp, 'korb'),
    } });
  const post = (p, o, kopf = {}) => fetch(basis + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...fenster(basis), ...kopf }, body: JSON.stringify(o ?? {}) });
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`${basis}/api/engine`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    assert.equal((await post('/api/app/quellen/verbinden', { art: 'gmail', adresse: BENUTZER, passwort: PASSWORT }, { Origin: 'https://fremd.example' })).status, 403);
    assert.equal((await post('/api/app/quellen/pruefen', { art: 'gmail', adresse: BENUTZER, passwort: PASSWORT }, { Origin: 'https://fremd.example' })).status, 403);
    assert.equal((await fetch(`${basis}/api/app/quellen/holen`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"art":"icloud"}' })).status, 403, 'curl ohne Fenster holt nichts');
    assert.equal((await post('/api/app/quellen/holen', { art: 'quatsch' })).status, 404);
    const v = await post('/api/app/quellen/verbinden', { art: 'icloud', adresse: BENUTZER, passwort: PASSWORT, abholen: 'knopf' });
    assert.equal(v.status, 200);
    const l = await (await fetch(`${basis}/api/app/quellen`)).text();
    assert.ok(!l.includes(PASSWORT)); assert.equal(JSON.parse(l).quellen.find((q) => q.id === 'icloud').verbunden, true);
    assert.equal((await post('/api/app/quellen/trennen', { art: 'icloud' })).status, 200);
    assert.equal(existsSync(join(tmp, 'schluessel', 'schluesselbund-ersatz.json')), true);
  } finally { await serverBeenden(server); }
});
