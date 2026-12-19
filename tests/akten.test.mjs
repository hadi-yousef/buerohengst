import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'akten-')), ablage = join(tmp, 'ablage');
cpSync(join(wurzel, 'tests', 'beispiele', 'post'), ablage, { recursive: true });
Object.assign(process.env, { ENGINE_ABLAGE_ORDNER: ablage, ENGINE_HEUTE: '2026-11-12', ENGINE_NICHT_OEFFNEN: '1' });
const P = await import('../werkzeuge/post.mjs');
const A = await import('../werkzeuge/akten.mjs');
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const json = (o, id) => JSON.parse(readFileSync(join(ablage, o, id, 'posten.json'), 'utf8'));
const BESCHEID = '2026-11-11 Finanzamt Bescheid 2025';

test('Nummern im Text: mit Stichwort und an der Form, keine Daten, IBAN oder Jahreszahlen', () => {
  const n = A.nummern('Zahl VA-2026/88213\nZugestellt am 10.11.2026\nIBAN AT26 4510 0000 0260 4913\nVerwendungszweck: StNr 91-123/4567 E2025\nRechnungsnummer: RE 2026-0042\nim Jahr 2025\nAuftrag ST-2026-118842');
  assert.deepEqual(n.map((x) => [x.nummer, x.art]), [['VA-2026/88213', 'geschaeftszahl'], ['91-123/4567', 'steuer'], ['ST-2026-118842', 'kennung']]);
  assert.equal(n.find((x) => x.nummer === 'VA-2026/88213').stelle, 'Zahl VA-2026/88213', 'die Fundstelle ist die Zeile');
  assert.equal(A.nummern('Zahlung bis 24.11.2026').length, 0, '„Zahlung“ ist kein „Zahl“, ein Datum keine Nummer');
});

test('Akten lesen: Steckbrief mit nächstem Schritt, Fristen, Beteiligten, Summe in Cent', () => {
  const r = A.aktenLesen(), s = r.akten.find((a) => a.name === 'Steuer 2025');
  assert.equal(r.akten.length, 1); assert.equal(s.zahl, 3); assert.equal(s.farbe, 'lila');
  assert.deepEqual([s.naechster.art, s.naechster.datum, s.naechster.tage], ['frist', '2026-11-30', 18]);
  assert.deepEqual(s.beteiligte.map((b) => [b.name, b.zahl]), [['Lohnbüro', 1], ['Steuerberatung Mag. Lindner', 2]]);
  assert.equal(s.summe.cent, 18000); assert.equal(s.summe.offenCent, 0, 'ein Angebot ist nichts Offenes');
  assert.equal(P.ablageLesen().ordner.find((o) => o.name === 'Steuer 2025').akte, true);
});

test('Vorschlag im Code: gleiche Steuernummer und Schlagwort, mit Fundstelle; neue Akte bei gleicher Geschäftszahl', () => {
  const r = A.aktenLesen(), v = r.vorschlaege.find((x) => x.id === BESCHEID);
  assert.equal(v.akte, 'Steuer 2025'); assert.equal(v.punkte, 4);
  assert.deepEqual(v.gruende.map((g) => [g.art, g.fund]), [['nummer', '91-123/4567'], ['schlagwort', 'Einkommensteuer']]);
  assert.match(v.gruende[0].stelle, /StNr 91-123\/4567/);
  assert.equal(r.vorschlaege.length, 1, 'sonst passt nichts: nur gleicher Absender allein reicht nicht');
  assert.deepEqual(r.neu.map((n) => [n.nummer, n.name, n.posten.length]), [['VA-2026/88213', 'Strafverfügung', 2]]);
  assert.equal(r.vorschlaege.some((x) => x.ordner === 'Verdächtig'), false, 'Verdächtiges wird nie vorgeschlagen');
});

test('Ja: in die Akte mit Protokoll, ohne Lernen; Summe und Fristen; Rückweg ohne Lernen; danach kein Vorschlag mehr', () => {
  const vorher = JSON.stringify(P.regeln());
  const r = A.zuordnen({ ordner: 'Behörden', id: BESCHEID, akte: 'Steuer 2025' });
  assert.deepEqual(r, { ordner: 'Steuer 2025', id: BESCHEID, von: 'Behörden' });
  assert.equal(JSON.stringify(P.regeln()), vorher, 'keine Absender-Regel gelernt');
  const j = json('Steuer 2025', BESCHEID); assert.equal(j.akte_von, 'Behörden'); assert.equal(j.art, 'behoerde', 'die Art bleibt');
  assert.match(j.protokoll.at(-1).was, /in die Akte „Steuer 2025“ gelegt/);
  assert.match(readFileSync(join(ablage, '.protokoll.jsonl'), 'utf8'), /"was":"akte-zuordnen"/);
  const s = A.aktenLesen().akten[0];
  assert.equal(s.summe.cent, 59200, '412,00 + 180,00 in Cent'); assert.equal(s.summe.offenCent, 41200);
  assert.deepEqual(s.fristen.map((f) => f.datum), ['2026-11-30', '2026-12-11', '2026-12-18'], 'Unterlagen, Beschwerde, Zahlung');
  assert.equal(A.aktenLesen().vorschlaege.length, 0);
  assert.equal(P.regelLernen(j, 'Steuer 2025'), null);
  const z = A.zurueck({ ordner: 'Steuer 2025', id: BESCHEID });
  assert.deepEqual(z, { ordner: 'Behörden', id: BESCHEID, akte: 'Steuer 2025' });
  assert.equal(JSON.stringify(P.regeln()), vorher, 'der Rückweg lehrt auch nichts');
  const k = json('Behörden', BESCHEID); assert.equal(k.akte_von, undefined); assert.deepEqual(k.akten_nein, ['Steuer 2025']);
  assert.equal(A.aktenLesen().vorschlaege.length, 0, 'nach dem Rückweg fragt Bürohengst nicht wieder');
});

test('Nein, neue Akte aus dem Vorschlag, „Keine Akte“, Fehler', () => {
  assert.throws(() => A.zuordnen({ ordner: 'Behörden', id: BESCHEID, akte: 'Rechnungen' }), /Akte gibt es nicht/, 'nur echte Akten');
  assert.throws(() => A.zuordnen({ ordner: 'Eingangskorb', id: 'Scan 2026-11-12 0832.pdf', akte: 'Steuer 2025' }), /noch nicht gelesen/);
  const n = A.aktenLesen().neu[0];
  const r = A.akteNeu({ name: n.name, farbe: 'orange', nummern: [n.nummer], posten: n.posten });
  assert.equal(r.name, 'Strafverfügung'); assert.equal(r.gelegt.length, 2); assert.deepEqual(r.fehlt, []);
  assert.deepEqual(JSON.parse(readFileSync(join(ablage, 'Strafverfügung', 'ordner.json'), 'utf8')).nummern, ['VA-2026/88213']);
  const s = A.aktenLesen(); assert.equal(s.neu.length, 0); assert.equal(s.akten.length, 2);
  const sv = s.akten.find((a) => a.name === 'Strafverfügung');
  assert.equal(sv.naechster.datum, '2026-11-24', 'Einspruch zuerst'); assert.equal(sv.summe.offenCent, 7000);
  assert.deepEqual(sv.beteiligte.map((b) => b.name), ['Bezirkshauptmannschaft Talheim']);
  mkdirSync(join(ablage, 'Behörden', 'x Lenker 2'));
  writeFileSync(join(ablage, 'Behörden', 'x Lenker 2', 'posten.json'), JSON.stringify({ titel: 'Mahnung VA-2026/88213', absender: 'BH Talheim', eingang: '2026-11-12T10:00', stand: 'neu', text: 'Zahl VA-2026/88213' }));
  assert.equal(A.aktenLesen().vorschlaege[0].akte, 'Strafverfügung');
  A.nein({ ordner: 'Behörden', id: 'x Lenker 2', akte: 'Strafverfügung' });
  assert.equal(A.aktenLesen().vorschlaege.length, 0); assert.equal(existsSync(join(ablage, 'Behörden', 'x Lenker 2')), true, 'bleibt, wo es ist');
  for (const id of ['k1', 'k2']) { mkdirSync(join(ablage, 'Bank', id)); writeFileSync(join(ablage, 'Bank', id, 'posten.json'), JSON.stringify({ titel: 'Kredit', eingang: '2026-11-01T10:00', text: 'Vertragsnummer KV-2026/5512' })); }
  assert.equal(A.aktenLesen().neu.length, 1); A.neuNein({ nummer: 'KV-2026/5512' }); assert.equal(A.aktenLesen().neu.length, 0);
});

test('Verdächtige Post in einer Akte zählt in keiner Summe und hat keine Frist', () => {
  const id = 'x falsche Rechnung';
  mkdirSync(join(ablage, 'Strafverfügung', id));
  writeFileSync(join(ablage, 'Strafverfügung', id, 'posten.json'), JSON.stringify({ titel: 'Zahlen Sie sofort', eingang: '2026-11-12T11:00', stand: 'neu', verdacht: 'gefälschte Zahlungsaufforderung',
    betraege: [{ was: 'Strafe', betrag: 999.99, faellig: '2026-11-13' }], fristen: [{ was: 'Zahlen', datum: '2026-11-13' }] }));
  const sv = A.aktenLesen().akten.find((a) => a.name === 'Strafverfügung');
  assert.equal(sv.summe.cent, 7000); assert.equal(sv.summe.ohneVerdacht, 1);
  assert.equal(sv.fristen.some((f) => f.posten.id === id), false); assert.equal(sv.naechster.datum, '2026-11-24');
});
