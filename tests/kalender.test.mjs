import { test } from 'node:test';
import { fenster } from './fenster-kopf.mjs';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeServer } from './probe-server.mjs';
import { serverBeenden } from './server-ende.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'kalender-')), ablage = join(tmp, 'ablage');
cpSync(join(wurzel, 'tests', 'beispiele', 'post'), ablage, { recursive: true });
Object.assign(process.env, { ENGINE_ABLAGE_ORDNER: ablage, ENGINE_HEUTE: '2026-11-12', ENGINE_NICHT_OEFFNEN: '1' });
const K = await import('../werkzeuge/kalender.mjs');
const P = await import('../werkzeuge/post.mjs');
const T = await import('../werkzeuge/tabellen.mjs');
const PL = await import('../werkzeuge/plattform.mjs');
test.after(() => rmSync(tmp, { recursive: true, force: true }));

const BS = String.fromCharCode(92);
const JETZT = new Date('2026-11-12T16:45:30.123Z');
const posten = (p) => ({ lose: false, ordner: 'Rechnungen', id: 'x', titel: 'Brief', absender: 'Stadtwerke', stand: 'gelesen', verdacht: null, art: null, doppelt: null, sha256: null, fristen: [], termine: [], ...p });
const entfalten = (t) => t.replace(/\r\n /g, '');
const zeilen = (t) => entfalten(t).split('\r\n');
const ereignisse = (t) => { const r = []; let a = null; for (const z of zeilen(t)) { if (z === 'BEGIN:VEVENT') a = []; else if (z === 'END:VEVENT') { r.push(a); a = null; } else if (a) a.push(z); } return r; };
const feld = (e, n) => e.find((z) => z.startsWith(`${n}:`) || z.startsWith(`${n};`));

test('Maskieren nach RFC 5545: Backslash, Strichpunkt, Komma, Zeilenumbruch; Steuerzeichen fallen weg', () => {
  assert.equal(K.maskieren('a,b;c\\d\ne'), `a${BS},b${BS};c${BS}${BS}d${BS}ne`);
  assert.equal(K.maskieren('x\r\ny\rz'), 'x\\ny\\nz');
  assert.equal(K.maskieren('a\u0000b\u0007c\u001fd\u007fe'), 'abcde');
  assert.equal(K.maskieren('Tab\there'), 'Tab\there', 'Tab ist erlaubt');
  assert.equal(K.maskieren(null), '');
});

test('Zeilen falten: höchstens 75 Oktette, Fortsetzung mit Leerzeichen, UTF-8-Zeichen bleiben ganz, Entfalten ergibt das Original', () => {
  for (const text of ['SUMMARY:' + 'x'.repeat(300), 'SUMMARY:' + 'ä'.repeat(100), 'SUMMARY:' + '€ö😀'.repeat(40), 'kurz']) {
    const g = K.falten(text), teile = g.split('\r\n');
    for (const z of teile) { assert.ok(Buffer.byteLength(z) <= 75, `Zeile mit ${Buffer.byteLength(z)} Oktetten`); assert.ok(!z.includes('�')); }
    for (const z of teile.slice(1)) assert.ok(z.startsWith(' '), 'Fortsetzung beginnt mit Leerzeichen');
    assert.equal(g.replace(/\r\n /g, ''), text);
    assert.equal(Buffer.from(g.replace(/\r\n /g, '')).toString('utf8'), text, 'gültiges UTF-8');
  }
  assert.equal(K.falten('kurz'), 'kurz'); assert.equal(K.falten('a'.repeat(75)), 'a'.repeat(75), '75 Oktette passen in eine Zeile');
  assert.equal(K.falten('a'.repeat(76)), `${'a'.repeat(75)}\r\n a`);
});

test('Daten rechnen im Code: Tag + 1 über Monats-, Jahres- und Schaltjahrgrenzen; Terminende über Mitternacht', () => {
  assert.deepEqual(['2026-11-30', '2026-12-31', '2028-02-28', '2027-02-28', '2026-03-28'].map((d) => K.tagPlus(d, 1)), ['2026-12-01', '2027-01-01', '2028-02-29', '2027-03-01', '2026-03-29']);
  assert.equal(K.kompakt('2026-11-20'), '20261120');
  assert.deepEqual(K.zeitPlus('2026-11-13', '23:30', 60), { datum: '2026-11-14', uhr: '00:30' });
  assert.deepEqual(K.zeitPlus('2026-12-31', '23:59', 60), { datum: '2027-01-01', uhr: '00:59' });
  assert.deepEqual(K.zeitPlus('2026-11-13', '09:30', 60), { datum: '2026-11-13', uhr: '10:30' });
});

test('Aufbau: CRLF überall, Kopf, Zeitzone Europe/Vienna mit Sommerzeit-Regel, jedes BEGIN hat sein END', () => {
  const t = K.kalenderText({ posten: [posten({ fristen: [{ was: 'Einspruch', datum: '2026-11-24' }] })], jetzt: JETZT });
  assert.ok(t.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:')); assert.ok(t.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/(^|[^\r])\n/.test(t), 'kein einzelnes LF');
  const z = zeilen(t);
  assert.ok(z.includes('X-WR-TIMEZONE:Europe/Vienna') && z.includes('TZID:Europe/Vienna') && z.includes('METHOD:PUBLISH') && z.includes('CALSCALE:GREGORIAN'));
  assert.ok(z.includes('RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU') && z.includes('RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU'), 'Umstellung am letzten Sonntag im März und Oktober');
  assert.ok(z.includes('TZOFFSETTO:+0200') && z.includes('TZOFFSETTO:+0100'));
  for (const w of ['VCALENDAR', 'VEVENT', 'VALARM', 'VTIMEZONE', 'STANDARD', 'DAYLIGHT']) assert.equal(z.filter((x) => x === `BEGIN:${w}`).length, z.filter((x) => x === `END:${w}`).length, w);
  assert.ok(t.split('\r\n').every((x) => Buffer.byteLength(x) <= 75), 'keine Zeile über 75 Oktette');
  assert.equal(K.kalenderText({ posten: [], jetzt: JETZT }).includes('BEGIN:VEVENT'), false, 'ohne Einträge ein gültiger leerer Kalender');
});

test('Frist: ganztägig, Erinnerung am Vortag 9 Uhr, im Kalender „frei“; Datum und Beschreibung stimmen', () => {
  const [e] = ereignisse(K.kalenderText({ posten: [posten({ titel: 'Mahnung Mobilfunk', absender: 'Mobilfunk GmbH', fristen: [{ was: 'Zahlung', datum: '2026-11-30', grundlage: 'laut Mahnung, 14 Tage' }] })], jetzt: JETZT }));
  assert.equal(feld(e, 'DTSTART'), 'DTSTART;VALUE=DATE:20261130'); assert.equal(feld(e, 'DTEND'), 'DTEND;VALUE=DATE:20261201', 'Ende ist der Folgetag');
  assert.equal(feld(e, 'SUMMARY'), 'SUMMARY:Frist: Zahlung – Mobilfunk GmbH');
  assert.equal(feld(e, 'DESCRIPTION'), 'DESCRIPTION:laut Mahnung\\, 14 Tage\\nSchriftstück: Mahnung Mobilfunk (Mobilfunk GmbH)');
  assert.equal(feld(e, 'DTSTAMP'), 'DTSTAMP:20261112T164530Z');
  assert.ok(e.includes('TRANSP:TRANSPARENT'));
  const a = e.slice(e.indexOf('BEGIN:VALARM'), e.indexOf('END:VALARM') + 1);
  assert.deepEqual(a.map((x) => x.split(':')[0]), ['BEGIN', 'ACTION', 'DESCRIPTION', 'TRIGGER', 'END']); assert.ok(a.includes('ACTION:DISPLAY') && a.includes('TRIGGER:-PT15H'));
  assert.equal(K.ERINNERUNG, '-PT15H');
});

test('Termin mit Uhrzeit: Ortszeit Europe/Vienna, eine Stunde, Ort, ohne Erinnerung; über Mitternacht; ohne Uhrzeit ganztägig', () => {
  const t = K.kalenderText({ posten: [posten({ termine: [{ was: 'Beratungsgespräch', datum: '2026-11-24', uhr: '09:30', ort: 'Rathaus, Zimmer 4; 1. Stock' }, { was: 'Spät', datum: '2026-11-25', uhr: '23:30' }, { was: 'Zustellung', datum: '2026-11-16', uhr: null }] })], jetzt: JETZT });
  const es = ereignisse(t), n = (w) => es.find((e) => feld(e, 'SUMMARY') === `SUMMARY:${w}`);
  const b = n('Beratungsgespräch');
  assert.equal(feld(b, 'DTSTART'), 'DTSTART;TZID=Europe/Vienna:20261124T093000'); assert.equal(feld(b, 'DTEND'), 'DTEND;TZID=Europe/Vienna:20261124T103000');
  assert.equal(feld(b, 'LOCATION'), `LOCATION:Rathaus${BS}, Zimmer 4${BS}; 1. Stock`); assert.ok(!b.includes('BEGIN:VALARM') && !b.includes('TRANSP:TRANSPARENT'));
  assert.equal(feld(n('Spät'), 'DTEND'), 'DTEND;TZID=Europe/Vienna:20261126T003000', 'Ende nach Mitternacht am Folgetag');
  assert.equal(feld(n('Zustellung'), 'DTSTART'), 'DTSTART;VALUE=DATE:20261116', 'ohne Uhrzeit ganztägig'); assert.equal(feld(n('Zustellung'), 'DTEND'), 'DTEND;VALUE=DATE:20261117');
});

test('Ohne verdächtige Post, ohne Doppeltes, ohne Erledigtes und Abgelegtes, ohne ungelesene lose Dateien', () => {
  const f = [{ was: 'Frist', datum: '2026-12-01' }];
  const alle = [posten({ id: 'gut', fristen: f }), posten({ id: 'neu', stand: 'neu', fristen: f }), posten({ id: 'vorgemerkt', stand: 'vorgemerkt', fristen: f }), posten({ id: 'kalender', stand: 'im-kalender', fristen: f }),
    posten({ id: 'verdacht', verdacht: 'Absender gefälscht', fristen: f }), posten({ id: 'betrug', art: 'betrug', fristen: f }), posten({ id: 'doppelt', doppelt: { ordner: 'Rechnungen', id: 'gut' }, fristen: f }),
    posten({ id: 'erledigt', stand: 'erledigt', fristen: f }), posten({ id: 'abgelegt', stand: 'abgelegt', fristen: f }), posten({ id: 'lose', lose: true, fristen: f })];
  const ids = K.eintraege(alle).length; assert.equal(ids, 4, 'gut, neu, vorgemerkt, im Kalender');
  assert.equal(ereignisse(K.kalenderText({ posten: alle, jetzt: JETZT })).length, 4);
  assert.ok(!K.kalenderText({ posten: alle, jetzt: JETZT }).includes('Absender gefälscht'));
});

test('UID: stabil, je Eintrag eindeutig, ein verschobenes Datum ändert den Eintrag statt einen neuen zu machen, Doppeltes im Schriftstück zählt einmal', () => {
  const p = (fristen, extra = {}) => posten({ sha256: 'a'.repeat(64), fristen, ...extra });
  const f = [{ was: 'Rate', datum: '2026-12-01' }, { was: 'Rate', datum: '2027-01-01' }, { was: 'Kündigen', datum: '2026-12-31' }, { was: 'Kündigen', datum: '2026-12-31' }];
  const uid = (t) => ereignisse(t).map((e) => feld(e, 'UID'));
  const a = uid(K.kalenderText({ posten: [p(f)], jetzt: JETZT })), b = uid(K.kalenderText({ posten: [p(f)], jetzt: new Date('2027-01-01T00:00:00Z') }));
  assert.equal(a.length, 3, 'zweimal „Kündigen“ am selben Tag ist ein Eintrag'); assert.equal(new Set(a).size, 3, 'alle verschieden');
  assert.deepEqual(a, b, 'gleiche Eingabe, gleiche UIDs, auch zu anderer Zeit');
  assert.ok(a.every((u) => /^UID:[0-9a-f]{32}@buerohengst\.localhost$/.test(u)));
  const verschoben = uid(K.kalenderText({ posten: [p([{ was: 'Rate', datum: '2026-12-15' }, { was: 'Rate', datum: '2027-01-01' }, { was: 'Kündigen', datum: '2026-12-31' }])], jetzt: JETZT }));
  assert.deepEqual([...verschoben].sort(), [...a].sort(), 'neues Datum, gleiche UID');
  const verlegt = uid(K.kalenderText({ posten: [p(f, { ordner: 'Bank', id: 'umbenannt' })], jetzt: JETZT }));
  assert.deepEqual(verlegt, a, 'mit Prüfsumme des Originals ändert Umbenennen und Verschieben nichts');
  const ohne = (o, i) => uid(K.kalenderText({ posten: [posten({ ordner: o, id: i, fristen: [{ was: 'X', datum: '2026-12-01' }] })], jetzt: JETZT }))[0];
  assert.notEqual(ohne('A', '1'), ohne('A', '2'), 'ohne Prüfsumme zählt Ordner und Name'); assert.equal(ohne('A', '1'), ohne('A', '1'));
});

test('Lange und besondere Texte: Zeilen werden gefaltet und ergeben entfaltet den maskierten Text', () => {
  const was = `Zahlung, Rate 1; wichtig ${'sehr lang '.repeat(20)}ö€`;
  const t = K.kalenderText({ posten: [posten({ absender: 'Müller & Söhne, GmbH', fristen: [{ was, datum: '2026-12-01' }] })], jetzt: JETZT });
  assert.ok(t.split('\r\n').every((z) => Buffer.byteLength(z) <= 75));
  const [e] = ereignisse(t);
  assert.equal(feld(e, 'SUMMARY'), `SUMMARY:${K.maskieren(`Frist: ${was} – Müller & Söhne, GmbH`)}`);
  assert.ok(feld(e, 'SUMMARY').includes(`Zahlung${BS}, Rate 1${BS}; wichtig`) && feld(e, 'SUMMARY').includes(`Söhne${BS}, GmbH`), 'Komma und Strichpunkt maskiert');
});

test('Aus der erfundenen Ablage: genau die offenen Fristen und Termine der Tabelle, nichts aus „Verdächtig“', () => {
  const a = P.allesLesen(), e = K.eintraege(a.posten), tab = T.tabelle('fristen', a);
  assert.ok(e.length > 0);
  assert.equal(e.length, tab.zeilen.filter((z) => z.stand === 'offen').length, 'dieselbe Regel wie die Tabelle „Fristen und Termine“');
  assert.equal(e.length, 9, 'gemessen an den Beispielen: 5 Fristen und 4 Termine (Stand 12.11.2026)');
  assert.equal(e.filter((x) => x.art === 'frist').length, 5);
  const t = K.kalenderText({ posten: a.posten, jetzt: JETZT });
  assert.equal(ereignisse(t).length, e.length);
  assert.equal(new Set(ereignisse(t).map((x) => feld(x, 'UID'))).size, e.length, 'jede UID einmal');
});

test('plattform.webcalOeffnen: nur die eigene Adresse; in Prüfungen wird nichts geöffnet', () => {
  assert.deepEqual(PL.webcalOeffnen('webcal://localhost:3600/api/app/post/kalender.ics'), { url: 'webcal://localhost:3600/api/app/post/kalender.ics', probe: true });
  for (const u of ['webcal://fremd.example/api/app/post/kalender.ics', 'https://localhost:3600/api/app/post/kalender.ics', 'webcal://localhost:3600/api/app/post/kalender.ics?x=1', 'webcal://localhost.fremd.example/api/app/post/kalender.ics', 'webcal://localhost:3600/anderes.ics', 'file:///etc/passwd', '']) assert.throws(() => PL.webcalOeffnen(u), /eigenen Kalender/, u);
});

test('Server: GET liefert text/calendar (auch HEAD), „Abonnieren“ öffnet nur den eigenen Kalender und nur von hier', async () => {
  const t2 = mkdtempSync(join(tmpdir(), 'kalender-srv-')); cpSync(join(wurzel, 'tests', 'beispiele', 'post'), join(t2, 'ablage'), { recursive: true });
  const { port, basis, server } = await probeServer(t2);
  try {
    const g = await fetch(`${basis}/api/app/post/kalender.ics`), text = await g.text();
    assert.equal(g.status, 200); assert.equal(g.headers.get('content-type'), 'text/calendar; charset=utf-8'); assert.match(g.headers.get('content-disposition'), /inline; filename="buerohengst-fristen\.ics"/);
    assert.ok(text.startsWith('BEGIN:VCALENDAR\r\n') && text.endsWith('END:VCALENDAR\r\n')); assert.equal(text.split('BEGIN:VEVENT').length - 1, 9);
    assert.equal(Number(g.headers.get('content-length')), Buffer.byteLength(text));
    const h = await fetch(`${basis}/api/app/post/kalender.ics`, { method: 'HEAD' }); assert.equal(h.status, 200); assert.equal((await h.text()), ''); assert.equal(h.headers.get('content-type'), 'text/calendar; charset=utf-8');
    assert.equal((await fetch(`${basis}/api/app/post/kalender.ics`, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: '{}' })).status, 405);
    assert.equal((await fetch(`${basis}/api/app/post/kalender-abonnieren`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 403, 'Abonnieren nur aus dem Fenster (F-101)');
    const ab = await fetch(`${basis}/api/app/post/kalender-abonnieren`, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(ab.status, 200); assert.deepEqual(await ab.json(), { ok: true, url: `webcal://localhost:${port}/api/app/post/kalender.ics`, probe: true });
    assert.equal((await fetch(`${basis}/api/app/post/kalender-abonnieren`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://fremd.example' }, body: '{}' })).status, 403);
    assert.equal((await fetch(`${basis}/api/app/post/kalender-abonnieren`)).status, 405);
  } finally { await serverBeenden(server); rmSync(t2, { recursive: true, force: true }); }
});
