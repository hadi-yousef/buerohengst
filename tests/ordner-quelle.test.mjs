import { dateiLink } from './datei-link.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeServer } from './probe-server.mjs';
import { serverBeenden } from './server-ende.mjs';
import { fenster } from './fenster-kopf.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), doks = join(wurzel, 'tests', 'beispiele', 'dokumente');
const tmp = mkdtempSync(join(tmpdir(), 'ordner-quelle-')), ablage = join(tmp, 'ablage'), korb = join(ablage, 'Eingangskorb'), quelle = join(tmp, 'Scanner');
mkdirSync(korb, { recursive: true }); mkdirSync(quelle);
Object.assign(process.env, { ENGINE_ABLAGE_ORDNER: ablage, ENGINE_BUEROHENGST_ORDNER: join(tmp, 'g'), ENGINE_SCHLUESSEL_ORDNER: join(tmp, 'schluessel'), ENGINE_NICHT_OEFFNEN: '1', ENGINE_HEUTE: '2026-11-12' });
const Q = await import('../werkzeuge/quellen.mjs');
const P = await import('../werkzeuge/post.mjs');
test.after(() => rmSync(tmp, { recursive: true, force: true }));

const VOR = Date.now() / 1000 - 120;
const hinein = (von, als = von, alt = true) => { copyFileSync(join(doks, von), join(quelle, als)); const zeit = alt ? VOR : Date.now() / 1000; utimesSync(join(quelle, als), zeit, zeit); };
const imKorb = () => readdirSync(korb).filter((n) => !n.startsWith('.')).sort();
const stand = () => JSON.parse(readFileSync(join(tmp, 'g', 'quellen.json'), 'utf8'));
const abdruck = () => readdirSync(quelle, { withFileTypes: true }).map((e) => { const s = statSync(join(quelle, e.name)); return `${e.name}|${e.isDirectory() ? 'ordner' : s.size}|${s.mtimeMs}`; }).sort();

test('Prüfen: nur ein lesbarer, ganzer Pfad zu einem Ordner außerhalb der Ablage; gezählt wird, was Bürohengst lesen kann', () => {
  hinein('Rechnung Druckerei.pdf'); hinein('Elternabend.txt'); writeFileSync(join(quelle, 'Notiz.xyz'), 'unbekannte Art');
  const r = Q.ordnerPruefen(quelle);
  assert.deepEqual([r.ok, r.dateien], [true, 2], 'die .xyz-Datei liest Bürohengst nicht');
  for (const [p, muster] of [[join(tmp, 'gibt-es-nicht'), /gibt es nicht/], [join(quelle, 'Elternabend.txt'), /kein Ordner/], ['Scanner', /ganzen Pfad/], ['', /ganzen Pfad/], [`${quelle}\u0007`, /ganzen Pfad|gibt es nicht/],
    [ablage, /liegt in der Ablage/], [korb, /liegt in der Ablage/], ['/', /oberste Ordner/]]) assert.throws(() => Q.ordnerPruefen(p), (e) => e.code === 400 && muster.test(e.message), String(p));
  assert.equal(Q.ordnerPruefen('~/').echt.length > 1, true, '~ steht für den Benutzerordner');
  assert.ok(!Q.quellenStand().ordner, 'Prüfen verbindet nichts');
});

test('Verbinden und Abholen: kopiert in den Eingangskorb, der Quellordner bleibt Byte für Byte unberührt; nichts doppelt', async () => {
  const vorher = abdruck(), inhalte = Object.fromEntries(['Rechnung Druckerei.pdf', 'Elternabend.txt'].map((n) => [n, readFileSync(join(quelle, n))]));
  const v = await Q.verbinden({ art: 'ordner', pfad: quelle });
  assert.deepEqual([v.ok, v.dateien], [true, 2]);
  await new Promise((r) => setTimeout(r, 50));
  const r = await Q.holen('ordner');
  const gesamt = imKorb(); assert.deepEqual(gesamt, ['Elternabend.txt', 'Rechnung Druckerei.pdf']);
  for (const [n, b] of Object.entries(inhalte)) assert.deepEqual(readFileSync(join(korb, n)), b, `${n}: gleicher Inhalt`);
  assert.equal(r.uebersprungen, 1, 'die .xyz-Datei wird übersprungen');
  assert.deepEqual(abdruck(), vorher, 'im Quellordner ist nichts gelöscht, umbenannt, verschoben oder geändert');
  assert.deepEqual((await Q.holen('ordner')).neu, 0, 'zweiter Lauf: nichts Neues'); assert.deepEqual(imKorb(), gesamt, 'nichts doppelt');
  assert.deepEqual(abdruck(), vorher);
  const protokoll = readFileSync(join(ablage, '.protokoll.jsonl'), 'utf8');
  assert.match(protokoll, /"wer":"Ordner-Quelle","was":"eingang"/);
});

test('Gemerkt per SHA-256 in quellen.json, ohne Inhalte und ohne Passwort; Name, Größe, Zeit sparen das erneute Lesen', async () => {
  const q = stand().ordner;
  assert.equal(q.pfad, realpathSync(quelle), 'der echte Pfad des Ordners');
  assert.equal(q.gemerkt.length, 2); for (const g of q.gemerkt) assert.match(g.s, /^[0-9a-f]{64}$/);
  const roh = readFileSync(join(tmp, 'g', 'quellen.json'), 'utf8');
  assert.ok(q.gemerkt.every((g) => ['s', 'n', 'g', 'm'].every((k) => k in g) && Object.keys(g).length === 4), 'je Datei nur Prüfsumme, Name, Größe, Zeit');
  assert.ok(!roh.includes(readFileSync(join(doks, 'Elternabend.txt'), 'utf8').slice(0, 40)), 'kein Inhalt in der Quellen-Datei');
  assert.ok(!/passwort/i.test(roh));
});

test('Gleicher Inhalt kommt nie noch einmal: umbenannt, kopiert, oder aus dem Eingangskorb schon abgelegt', async () => {
  const vorher = imKorb();
  renameSync(join(quelle, 'Elternabend.txt'), join(quelle, 'Elternabend umbenannt.txt'));
  copyFileSync(join(doks, 'Rechnung Druckerei.pdf'), join(quelle, 'Rechnung Kopie.pdf')); utimesSync(join(quelle, 'Rechnung Kopie.pdf'), VOR, VOR);
  const r = await Q.holen('ordner');
  assert.equal(r.neu, 0); assert.equal(r.doppelt, 2); assert.deepEqual(imKorb(), vorher, 'nichts kommt noch einmal in den Korb');
  mkdirSync(join(ablage, 'Rechnungen')); renameSync(join(korb, 'Rechnung Druckerei.pdf'), join(ablage, 'Rechnungen', 'Rechnung Druckerei.pdf'));
  assert.equal((await Q.holen('ordner')).neu, 0); assert.ok(!existsSync(join(korb, 'Rechnung Druckerei.pdf')));
});

test('Neue Dateien kommen beim nächsten Mal; eine frische Datei (noch im Schreiben) wartet; Unterordner, Verknüpfungen, Verstecktes bleiben außen vor', async (t) => {
  hinein('Brief Finanzamt.png', 'Brief Finanzamt.png', false);
  const r1 = await Q.holen('ordner'); assert.equal(r1.wartet, 1); assert.ok(!imKorb().includes('Brief Finanzamt.png'));
  utimesSync(join(quelle, 'Brief Finanzamt.png'), VOR, VOR);
  mkdirSync(join(quelle, 'Alt')); copyFileSync(join(doks, 'Paket wartet.eml'), join(quelle, 'Alt', 'Paket wartet.eml')); utimesSync(join(quelle, 'Alt', 'Paket wartet.eml'), VOR, VOR);
  copyFileSync(join(doks, 'Hosting Dezember.eml'), join(quelle, '.versteckt.eml')); utimesSync(join(quelle, '.versteckt.eml'), VOR, VOR);
  copyFileSync(join(doks, 'Ihre Bestellung 40817.eml'), join(tmp, 'woanders.eml')); utimesSync(join(tmp, 'woanders.eml'), VOR, VOR); dateiLink(t, join(tmp, 'woanders.eml'), join(quelle, 'Verknüpfung.eml'));
  const r2 = await Q.holen('ordner'); assert.equal(r2.neu, 1); assert.equal(r2.wartet, 0);
  assert.ok(imKorb().includes('Brief Finanzamt.png')); assert.ok(!imKorb().some((n) => /Paket|versteckt|Verknüpfung|Hosting|Bestellung/.test(n)), 'nichts aus Unterordnern, Verstecktem, Verknüpfungen');
});

test('Programme, Skripte und falsche Inhalte kommen nicht in den Korb; es wird nicht jede Minute neu versucht', async () => {
  writeFileSync(join(quelle, 'Rechnung.pdf.exe'), 'MZ\u0090\u0000programm'); writeFileSync(join(quelle, 'Falsch.pdf'), 'MZ\u0090\u0000kein PDF'); writeFileSync(join(quelle, 'Leer.pdf'), '');
  for (const n of ['Rechnung.pdf.exe', 'Falsch.pdf', 'Leer.pdf']) utimesSync(join(quelle, n), VOR, VOR);
  const r = await Q.holen('ordner');
  assert.equal(r.neu, 0); assert.equal(r.uebersprungen, 4, 'Notiz.xyz, .exe, Falsch.pdf, Leer.pdf'); assert.ok(!imKorb().some((n) => /exe|Falsch|Leer/.test(n)));
  assert.equal((await Q.holen('ordner')).uebersprungen, 3, 'Falsch.pdf ist gemerkt und wird nicht noch einmal versucht; Notiz.xyz, .exe und die leere Datei sieht man schon an Endung und Größe');
});

test('Nur Dateien, die nach dem Verbinden-Stichtag (14 Tage zurück) entstanden sind; zu große werden übersprungen', async () => {
  const s = stand(); const kopie = JSON.stringify(s);
  s.ordner.seitMs = Date.now() + 3600e3; writeFileSync(join(tmp, 'g', 'quellen.json'), JSON.stringify(s));
  hinein('Kündigungsbestätigung Fitness.pdf');
  assert.equal((await Q.holen('ordner')).neu, 0, 'alles ist älter als der Stichtag'); assert.ok(!imKorb().includes('Kündigungsbestätigung Fitness.pdf'));
  s.ordner.seitMs = 0; writeFileSync(join(tmp, 'g', 'quellen.json'), JSON.stringify(s));
  process.env.ENGINE_EINGANG_MAX = '100';
  try { const r = await Q.holen('ordner'); assert.equal(r.neu, 0); assert.ok(r.uebersprungen >= 1, 'größer als die Grenze'); assert.ok(!imKorb().includes('Kündigungsbestätigung Fitness.pdf')); }
  finally { delete process.env.ENGINE_EINGANG_MAX; }
  const verlauf = JSON.parse(kopie); assert.ok(verlauf.ordner.seitMs > 0 && verlauf.ordner.seitMs < Date.now(), 'beim Verbinden steht der Stichtag 14 Tage vor jetzt');
  assert.ok(Math.abs((Date.now() - verlauf.ordner.seitMs) / 86400e3 - 14) < 0.1);
  assert.equal((await Q.holen('ordner')).neu, 1, 'ohne Stichtag und Größengrenze kommt sie');
});

test('Anzeige in der Post (Quellen), Fehler wenn der Ordner fehlt, Trennen lässt Ordner und Eingangskorb unberührt', async () => {
  const q = P.ablageLesen().quellen.find((x) => x.id === 'ordner');
  assert.deepEqual([q.verbunden, q.adresse, q.stand], [true, Q.quellenListe().find((x) => x.id === 'ordner').adresse, 'verbunden']);
  assert.ok(!JSON.stringify(P.ablageLesen().quellen).includes('gemerkt'), 'die Liste der Prüfsummen geht nicht an die Oberfläche');
  renameSync(quelle, `${quelle}-weg`);
  await assert.rejects(Q.holen('ordner'), (e) => e.code === 409 && /gibt es nicht/.test(e.message));
  assert.match(Q.quellenListe().find((x) => x.id === 'ordner').stand, /^Fehler: .*gibt es nicht/);
  renameSync(`${quelle}-weg`, quelle);
  await Q.holen('ordner'); assert.equal(Q.quellenListe().find((x) => x.id === 'ordner').fehler, null, 'der Fehler ist weg, sobald es wieder klappt');
  const vorher = abdruck(), korbVorher = imKorb();
  assert.deepEqual(await Q.trennen({ art: 'ordner' }), { ok: true });
  assert.equal(Q.quellenListe().find((x) => x.id === 'ordner').verbunden, false); assert.ok(!stand().ordner);
  assert.deepEqual(abdruck(), vorher); assert.deepEqual(imKorb(), korbVorher);
  await assert.rejects(Q.holen('ordner'), /nicht verbunden/);
  await assert.rejects(Q.verbinden({ art: 'ordner', pfad: ablage }), /liegt in der Ablage/);
});

test('Server: pruefen, verbinden, holen, trennen für „ordner“; steuern nur von der eigenen Seite', async () => {
  const t2 = mkdtempSync(join(tmpdir(), 'ordner-srv-')), q2 = join(t2, 'Scan'); mkdirSync(q2); mkdirSync(join(t2, 'ablage', 'Eingangskorb'), { recursive: true });
  copyFileSync(join(doks, 'Paket wartet.eml'), join(q2, 'Paket wartet.eml')); utimesSync(join(q2, 'Paket wartet.eml'), VOR, VOR);
  const { basis, server } = await probeServer(t2);
  const post = (p, o, kopf = {}) => fetch(basis + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...fenster(basis), ...kopf }, body: JSON.stringify(o ?? {}) });
  try {
    assert.equal((await post('/api/app/quellen/verbinden', { art: 'ordner', pfad: q2 }, { Origin: 'https://fremd.example' })).status, 403);
    assert.equal((await post('/api/app/quellen/pruefen', { art: 'ordner', pfad: q2 }, { Origin: 'https://fremd.example' })).status, 403);
    assert.equal((await post('/api/app/quellen/pruefen', { art: 'ordner', pfad: join(t2, 'nix') })).status, 400);
    const p = await post('/api/app/quellen/pruefen', { art: 'ordner', pfad: q2 }); assert.equal(p.status, 200); assert.equal((await p.json()).dateien, 1);
    assert.equal((await post('/api/app/quellen/verbinden', { art: 'ordner', pfad: q2 })).status, 200);
    let l = (await (await fetch(`${basis}/api/app/quellen`)).json()).quellen.find((x) => x.id === 'ordner'); assert.equal(l.verbunden, true);
    const h = await (await post('/api/app/quellen/holen', { art: 'ordner' })).json(); assert.ok(h.ok || h.laeuft);
    for (let i = 0; i < 50 && !existsSync(join(t2, 'ablage', 'Eingangskorb', 'Paket wartet.eml')); i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(existsSync(join(t2, 'ablage', 'Eingangskorb', 'Paket wartet.eml'))); assert.ok(existsSync(join(q2, 'Paket wartet.eml')), 'das Original bleibt');
    const posten = await (await fetch(`${basis}/api/app/post`)).json(); assert.equal(posten.quellen.find((x) => x.id === 'ordner').verbunden, true);
    assert.equal((await post('/api/app/quellen/trennen', { art: 'ordner' })).status, 200);
    l = (await (await fetch(`${basis}/api/app/quellen`)).json()).quellen.find((x) => x.id === 'ordner'); assert.equal(l.verbunden, false);
    assert.equal((await post('/api/app/quellen/holen', { art: 'quatsch' })).status, 404);
  } finally { await serverBeenden(server); rmSync(t2, { recursive: true, force: true }); }
});
