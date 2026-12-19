import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'post-')), ablage = join(tmp, 'ablage');
cpSync(join(wurzel, 'tests', 'beispiele', 'post'), ablage, { recursive: true });
Object.assign(process.env, { ENGINE_ABLAGE_ORDNER: ablage, ENGINE_HEUTE: '2026-11-12', ENGINE_NICHT_OEFFNEN: '1' });
const Z = await import('../public/post-zeit.js');
const P = await import('../werkzeuge/post.mjs');
test.after(() => rmSync(tmp, { recursive: true, force: true }));

test('Rechnen: Tage, Wochentage, Zeitumstellung, „morgen“', () => {
  assert.equal(Z.tageZwischen('2026-11-12', '2026-11-13'), 1);
  assert.equal(Z.tageZwischen('2026-11-12', '2026-11-24'), 12);
  assert.equal(Z.tageZwischen('2026-11-12T23:59', '2026-11-12'), 0, 'Uhrzeit zählt nicht');
  assert.equal(Z.tageZwischen('2026-03-28', '2026-03-30'), 2, 'Sommerzeit');
  assert.equal(Z.tageZwischen('2026-10-24', '2026-10-26'), 2, 'Winterzeit');
  assert.equal(Z.plusTage('2026-11-10', 14), '2026-11-24');
  assert.equal(Z.wochentag('2026-11-12'), 'Do');
  assert.equal(Z.tagKurz('2026-11-24', '2026-11-12'), 'Di 24.11.');
  assert.equal(Z.tagKurz('2027-01-31', '2026-11-12'), 'So 31.01.2027', 'anderes Jahr mit Jahreszahl');
  assert.deepEqual([0, 1, 12, -1, -3].map(Z.bisText), ['heute', 'morgen', 'in 12 Tagen', 'seit gestern', 'seit 3 Tagen']);
  assert.deepEqual([-1, 0, 14, 15].map(Z.dringlich), ['r', 'o', 'o', '']);
  assert.equal(Z.istDatum('2027-06-31'), false, 'den 31. Juni gibt es nicht (Fehler von Qwen3.5-4B in einer Messung)');
  assert.equal(Z.istDatum('2028-02-29'), true); assert.equal(Z.istDatum('2027-02-29'), false);
  assert.equal(Z.wannText('2026-11-12T08:14', '2026-11-12'), 'heute'); assert.equal(Z.wannText('2026-11-11T08:14', '2026-11-12'), 'gestern'); assert.equal(Z.wannText('2026-11-09T08:14', '2026-11-12'), '09.11.');
});

test('Rechnen: Beträge auf Deutsch und IBAN-Prüfziffer', () => {
  assert.equal(Z.geld(1245.15), '1.245,15'); assert.equal(Z.geld(0.1 + 0.2), '0,30'); assert.equal(Z.geld(-5), '−5,00'); assert.equal(Z.geld(1234567.8), '1.234.567,80');
  assert.equal(Z.euro(87.4), '87,40 €'); assert.equal(Z.euro(10, 'CHF'), '10,00 CHF');
  assert.ok(Z.betragFormen(1180).includes('1.180,00') && Z.betragFormen(1180).includes('1180,00'));
  assert.equal(Z.ibanOk('AT26 4510 0000 0260 4913'), true);
  assert.equal(Z.ibanOk('AT26 4510 0000 0260 491'), false, 'eine Ziffer fehlt (Fehler von gpt-oss-20b in einer Messung)');
  assert.equal(Z.ibanOk('AT26 4510 0000 0260 4931'), false, 'zwei Ziffern vertauscht');
  assert.equal(Z.ibanOk('DE89 3704 0044 0532 0130 00'), true); assert.equal(Z.ibanOk('DE89 3704 0044 0532 0130'), false, 'Länge für DE falsch');
  assert.equal(Z.ibanSchoen('at264510000002604913'), 'AT26 4510 0000 0260 4913');
});

test('Ablage lesen: Ordner, Zahlen, nächste Fälligkeit, Reihenfolge', () => {
  const d = P.ablageLesen(), o = (n) => d.ordner.find((x) => x.name === n);
  assert.equal(d.eingerichtet, true); assert.equal(d.heute, '2026-11-12'); assert.equal(d.ordner.length, 13);
  assert.ok(o('Eingangskorb').korb); assert.ok(o('Verdächtig').rot); assert.equal(d.ordner.at(-1).name, 'Verdächtig', 'Verdächtig steht hinten');
  assert.deepEqual(d.ordner.filter((x) => !x.korb).slice(0, 3).map((x) => x.name), ['Rechnungen', 'Behörden', 'Arbeit und Kunden'], 'zuletzt geändert zuerst');
  const r = o('Rechnungen');
  assert.deepEqual([r.zahl, r.neu, r.neuHeute, r.braucht], [5, 1, 1, 0]);
  assert.deepEqual(r.offen, { zahl: 3, summe: 454.3 }, 'Stadtwerke 87,40 + Wieser 54,90 + Huber 312,00; erledigte zählen nicht');
  assert.deepEqual([r.naechste.datum, r.naechste.tage, r.naechste.art, r.naechste.was], ['2026-11-13', 1, 'zahlung', '54,90 €']);
  assert.deepEqual(r.vorne, ['2026-11-12 Stadtwerke Strom Oktober', '2026-11-11 Inkasso Wieser Mahnung'], 'vorne die zwei neuesten (Entwurf E), auch die neue Stromrechnung');
  assert.deepEqual(o('Behörden').vorne, ['2026-11-12 BH Strafverfügung', '2026-11-11 Finanzamt Bescheid 2025']);
  assert.equal(o('Verträge und Abos').offen.zahl, 0, 'Monatsbeträge sind keine offenen Rechnungen');
  assert.deepEqual([o('Behörden').braucht, o('Verdächtig').braucht, o('Arbeit und Kunden').braucht], [1, 2, 1]);
  assert.equal(d.posten.filter((p) => p.brauchtDich).length, 4);
  assert.equal(o('Termine').naechste.was, '14:15', 'Termin mit Uhrzeit');
  assert.ok(!('_text' in d.posten[0]) && !('text' in d.posten[0]), 'die Übersicht schickt keinen ganzen Text');
  assert.deepEqual(P.zahlen(), { braucht: 4, korb: 2 });
});

test('Verdacht: eine gefälschte Rechnung bekommt keine Fälligkeit und zählt nicht bei „Offen“', () => {
  const id = '2026-11-12 Falsche Rechnung', ort = join(ablage, 'Verdächtig', id);
  mkdirSync(ort); writeFileSync(join(ort, 'posten.json'), JSON.stringify({ titel: 'Rechnung 2026-77', absender: 'Buchhaltung Muster', eingang: '2026-11-12T10:00', stand: 'neu',
    verdacht: 'Die IBAN gehört nicht zum Absender.', betraege: [{ was: 'Rechnungsbetrag', betrag: 480, faellig: '2026-11-14' }], fristen: [{ was: 'Zahlung', datum: '2026-11-13' }] }));
  try {
    const d = P.ablageLesen(), p = d.posten.find((x) => x.id === id), v = d.ordner.find((x) => x.name === 'Verdächtig');
    assert.equal(p.naechste, null, 'keine Fälligkeit aus einer Fälschung');
    assert.deepEqual([v.offen, v.naechste], [{ zahl: 0, summe: 0 }, null], 'nicht bei „Offen“, nicht vorne auf der Karte');
    assert.equal(p.brauchtDich, true, 'Nutzer soll sie trotzdem sehen');
    assert.deepEqual([p.betraege[0].tage, p.fristen[0].tage], [2, 1], 'die Tage stehen weiter am Wert');
  } finally { rmSync(ort, { recursive: true, force: true }); }
});


test('Lose Dateien: Eingang aus dem Namen, Mail-Kopf mit Umlauten', () => {
  const d = P.ablageLesen(), k = d.posten.filter((p) => p.ordner === 'Eingangskorb');
  const scan = k.find((p) => p.dateiArt === 'pdf'), mail = k.find((p) => p.dateiArt === 'mail');
  assert.deepEqual([scan.lose, scan.stand, scan.eingang, scan.quelle], [true, 'neu', '2026-11-12T08:32', 'scan']);
  assert.deepEqual([mail.titel, mail.absender, mail.eingang], ['Adventmarkt: Wer hilft beim Aufbau?', 'Elternverein Talheim', '2026-11-12T07:55']);
  assert.ok(mail.vorschau[1].t.includes('für den Adventmarkt'), 'quoted-printable entschlüsselt');
  assert.equal(P.zeitAusName('IMG_20261112_083200.jpg'), '2026-11-12T08:32');
  assert.equal(P.zeitAusName('Rechnung 4471.pdf'), null);
  const m = P.mailLesen(Buffer.from('From: =?UTF-8?B?QsO8cm8gTcO8bGxlcg==?= <a@b.example>\r\nSubject: =?utf-8?Q?Gr=C3=BC=C3=9Fe?=\r\n\r\nText'));
  assert.deepEqual([m.absender, m.betreff, m.text], ['Büro Müller', 'Grüße', 'Text']);
});

test('Ein Schriftstück: Textmarker an den Fundstellen, Tage bis zur Frist, Entwurf', () => {
  const s = P.postenEinzeln('Behörden', '2026-11-12 BH Strafverfügung'), m = Object.fromEntries(s.zeilen.filter((z) => z.mark).map((z) => [z.t, z.mark]));
  assert.equal(m['Geldstrafe: € 70,00'], 'b'); assert.equal(m['IBAN AT26 4510 0000 0260 4913'], 'b');
  assert.equal(m['Sie können gegen diese Strafverfügung Einspruch binnen zwei Wochen ab Zustellung erheben.'], 'o');
  assert.equal(s.fristen[0].tage, 12); assert.equal(s.betraege[0].ibanOk, true); assert.equal(s.brauchtDich, true);
  assert.equal(P.postenEinzeln('Arbeit und Kunden', '2026-11-11 Markus Eder Neubau').entwurf.betreff, 'Re: Besprechung Elektroinstallation Neubau');
  assert.equal(P.postenEinzeln('Behörden', 'gibt es nicht'), null);
  assert.equal(P.postenEinzeln('..', 'engine.json'), null); assert.equal(P.postenEinzeln('Behörden', '../Rechnungen'), null);
});

test('Suche: alle Wörter, auch im Inhalt', () => {
  assert.deepEqual(P.suchen('wallbox'), [{ ordner: 'Arbeit und Kunden', id: '2026-11-03 Elektro Lindl Angebot' }]);
  assert.deepEqual(P.suchen('adventmarkt aufbau').map((t) => t.ordner), ['Eingangskorb']);
  assert.deepEqual(P.suchen('x'), []); assert.deepEqual(P.suchen('wallbox gibtsnicht'), []);
});

test('Ordnen: verschieben mit Protokoll und Rückweg, Stand, neuer Ordner, Datei hinzufügen', () => {
  const id = '2026-11-12 Stadtwerke Strom Oktober';
  const r = P.verschieben('Rechnungen', id, 'Behörden');
  assert.deepEqual(r, { ordner: 'Behörden', id, gelernt: 'Stadtwerke Talheim' }, 'Bürohengst merkt sich den Absender');
  assert.equal(P.regeln()[P.absenderSchluessel('Stadtwerke Talheim')].ordner, 'Behörden'); P.regelWeg('Stadtwerke Talheim');
  assert.ok(existsSync(join(ablage, 'Behörden', id, 'posten.json')) && !existsSync(join(ablage, 'Rechnungen', id)));
  const j = JSON.parse(readFileSync(join(ablage, 'Behörden', id, 'posten.json'), 'utf8'));
  assert.match(j.protokoll.at(-1).was, /von „Rechnungen“ nach „Behörden“/);
  const log = readFileSync(join(ablage, '.protokoll.jsonl'), 'utf8').trim().split('\n').map((z) => JSON.parse(z)), zug = log.findLast((x) => x.was === 'verschoben');
  assert.deepEqual([zug.was, zug.von, zug.nach], ['verschoben', 'Rechnungen', 'Behörden']); assert.equal(log.at(-1).was, 'gelernt');
  assert.deepEqual(P.verschieben('Behörden', id, 'Rechnungen', 'Bürohengst'), { ordner: 'Rechnungen', id, gelernt: null }, 'Rückweg (nur Nutzers Ordnen lehrt)');
  mkdirSync(join(ablage, 'Werbung', id)); writeFileSync(join(ablage, 'Werbung', id, 'posten.json'), '{"titel":"anderer"}');
  assert.equal(P.verschieben('Rechnungen', id, 'Werbung').id, `${id} 2`);
  assert.equal(JSON.parse(readFileSync(join(ablage, 'Werbung', id, 'posten.json'), 'utf8')).titel, 'anderer');
  const zurueck = P.verschieben('Werbung', `${id} 2`, 'Rechnungen');
  assert.deepEqual({ ordner: zurueck.ordner, id: zurueck.id }, { ordner: 'Rechnungen', id: `${id} 2` }, 'der neue Name bleibt, wie im Finder'); P.regelWeg('Stadtwerke Talheim');
  for (const [o, i, n] of [['Rechnungen', zurueck.id, '../x'], ['Rechnungen', zurueck.id, '.versteckt'], ['Rechnungen', '../Behörden', 'Werbung'], ['..', 'engine.json', 'Werbung']]) {
    assert.throws(() => P.verschieben(o, i, n), (e) => e.code === 404, `${o}/${i} → ${n}`);
  }
  assert.ok(existsSync(join(ablage, 'Rechnungen', zurueck.id, 'posten.json')), 'bei falschem Ziel bleibt das Blatt, wo es ist');
  assert.deepEqual(P.standSetzen('Rechnungen', zurueck.id, 'vorgemerkt'), { stand: 'vorgemerkt', vorher: 'neu' });
  assert.equal(JSON.parse(readFileSync(join(ablage, 'Rechnungen', zurueck.id, 'posten.json'), 'utf8')).stand, 'vorgemerkt');
  assert.throws(() => P.standSetzen('Rechnungen', zurueck.id, 'bezahlt'), (e) => e.code === 400, 'zahlen gibt es nicht');
  assert.throws(() => P.standSetzen('Eingangskorb', 'Scan 2026-11-12 0832.pdf', 'erledigt'), (e) => e.code === 409, 'ungelesene Datei hat keinen Stand');
  assert.deepEqual(P.ordnerNeu('  Steuer   2026 '), { id: 'Steuer 2026' });
  assert.throws(() => P.ordnerNeu('steuer 2026'), (e) => e.code === 409, 'gibt es schon (Groß und klein wie im Finder)');
  for (const n of ['', '../böse', '.versteckt', 'a/b', 'a:b']) assert.throws(() => P.ordnerNeu(n), (e) => e.code === 400, n);
  assert.deepEqual(P.dateiAblegen('Steuer 2026', '../../Lohnzettel.pdf', Buffer.from('%PDF-1.4')), { id: 'Lohnzettel.pdf' }, 'nur der Name zählt');
  assert.deepEqual(P.dateiAblegen('Steuer 2026', 'Lohnzettel.pdf', Buffer.from('%PDF-1.4')), { id: 'Lohnzettel 2.pdf' });
  assert.throws(() => P.dateiAblegen('Steuer 2026', 'virus.pdf.exe', Buffer.from('x')), (e) => e.code === 400);
  assert.throws(() => P.dateiAblegen('Steuer 2026', 'leer.pdf', Buffer.alloc(0)), (e) => e.code === 400);
  assert.throws(() => P.dateiAblegen('gibtsnicht', 'x.pdf', Buffer.from('x')), (e) => e.code === 404);
});

test('Leere Ablage: nicht eingerichtet, „Übliche Ordner“ legt nur Fehlendes an', () => {
  const vorher = process.env.ENGINE_ABLAGE_ORDNER, neu = join(tmp, 'leer');
  process.env.ENGINE_ABLAGE_ORDNER = neu;
  try {
    assert.equal(P.ablageLesen().eingerichtet, false); assert.equal(existsSync(neu), false, 'Lesen legt nichts an');
    assert.equal(P.ueblicheAnlegen().length, P.UEBLICH.length);
    assert.deepEqual(JSON.parse(readFileSync(join(neu, 'Verdächtig', 'ordner.json'), 'utf8')), { art: 'betrug', farbe: 'rot' });
    assert.equal(P.ueblicheAnlegen().length, 0, 'zweimal: nichts doppelt');
    assert.equal(readdirSync(neu).filter((n) => !n.startsWith('.')).length, P.UEBLICH.length);
  } finally { process.env.ENGINE_ABLAGE_ORDNER = vorher; }
});

test('Server: Post lesen, ordnen nur von der eigenen Seite, Dateien nur aus der Ablage', async () => {
  const port = await freierPort(), basis = `http://localhost:${port}`;
  const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env: { ...process.env, PORT: String(port), ENGINE_ABLAGE_ORDNER: ablage, ENGINE_HEUTE: '2026-11-12', ENGINE_NICHT_OEFFNEN: '1',
    ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'),
    ENGINE_LERNEN_ORDNER: join(tmp, 'lernen'), ENGINE_AUFBAU_ORDNER: join(tmp, 'aufbauten'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_PAPIERKORB: join(tmp, 'korb'),
    } });
  const post = (p, o, kopf = {}) => fetch(basis + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...fenster(basis), ...kopf }, body: typeof o === 'string' ? o : JSON.stringify(o ?? {}) });
  const fremd = { Origin: 'https://fremd.example' };
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`${basis}/api/engine`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const d = await (await fetch(`${basis}/api/app/post`)).json();
    assert.equal(d.eingerichtet, true); assert.equal(d.heute, '2026-11-12'); assert.equal(d.ordner.length, 14, '13 Beispielordner und „Steuer 2026“ aus dem Test davor');
    assert.deepEqual(await (await fetch(`${basis}/api/app/post?zahl=1`)).json(), { braucht: 4, korb: 2 });
    const e = await (await fetch(`${basis}/api/app/post/posten?ordner=${encodeURIComponent('Behörden')}&id=${encodeURIComponent('2026-11-12 BH Strafverfügung')}`)).json();
    assert.equal(e.zeilen.filter((z) => z.mark).length, 3);
    assert.equal((await fetch(`${basis}/api/app/post/posten?ordner=..&id=engine.json`)).status, 404);
    assert.equal((await (await fetch(`${basis}/api/app/post/suche?q=wallbox`)).json()).treffer.length, 1);
    const seite = await fetch(`${basis}/api/app/post/seite?ordner=Eingangskorb&id=${encodeURIComponent('Scan 2026-11-12 0832.pdf')}&breite=200`);
    assert.ok(seite.status === 503 || (seite.ok && seite.headers.get('content-type') === 'image/png'), `Seite: ${seite.status}`);
    assert.equal((await fetch(`${basis}/datei/post/Eingangskorb/${encodeURIComponent('Scan 2026-11-12 0832.pdf')}`)).headers.get('content-type'), 'application/pdf');
    assert.equal((await fetch(`${basis}/datei/post/..%2F..%2Fengine.json/x`)).status, 404);
    assert.equal((await fetch(`${basis}/datei/post/Rechnungen/..%2F..%2F..%2Fengine.json`)).status, 404);
    assert.equal((await post('/api/app/post/ordner', { name: 'Fremd' }, fremd)).status, 403);
    assert.equal((await post('/api/app/post/verschieben', { ordner: 'Rechnungen', id: '2026-11-11 Inkasso Wieser Mahnung', nach: 'Werbung' }, fremd)).status, 403);
    assert.equal((await fetch(`${basis}/api/app/post/hinzufuegen?ordner=Eingangskorb&name=x.pdf`, { method: 'POST', headers: { ...fremd, 'Content-Type': 'application/octet-stream' }, body: 'x' })).status, 403);
    assert.equal((await fetch(`${basis}/api/app/post/ordner`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Fremd' }) })).status, 403, 'ohne Fenster');
    assert.equal(existsSync(join(ablage, 'Fremd')), false);
    const ok = await post('/api/app/post/verschieben', { ordner: 'Rechnungen', id: '2026-11-11 Inkasso Wieser Mahnung', nach: 'Werbung' });
    assert.equal(ok.status, 200); assert.ok(existsSync(join(ablage, 'Werbung', '2026-11-11 Inkasso Wieser Mahnung')));
    assert.equal((await post('/api/app/post/stand', { ordner: 'Werbung', id: '2026-11-11 Inkasso Wieser Mahnung', stand: 'erledigt' })).status, 200);
    const h = await fetch(`${basis}/api/app/post/hinzufuegen?ordner=Eingangskorb&name=${encodeURIComponent('Scan neu.pdf')}`, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/octet-stream' }, body: '%PDF-1.4 erfunden' });
    assert.deepEqual(await h.json(), { id: 'Scan neu.pdf' }); assert.equal(readFileSync(join(ablage, 'Eingangskorb', 'Scan neu.pdf'), 'utf8'), '%PDF-1.4 erfunden');
    assert.equal((await post('/api/app/post/finder', { ordner: 'Rechnungen' })).status, 200, 'Im Finder zeigen (ENGINE_NICHT_OEFFNEN: nur gemeldet)');
    assert.equal((await post('/api/app/post/oeffnen', { ordner: 'Eingangskorb', id: 'Scan neu.pdf' })).status, 200);
    assert.equal((await post('/api/app/post/oeffnen', { ordner: 'Eingangskorb', id: '../../engine.json' })).status, 404);
  } finally { await serverBeenden(server); }
});
