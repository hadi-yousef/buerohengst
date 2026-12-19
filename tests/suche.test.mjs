import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'suche-')), ablage = join(tmp, 'ablage');
Object.assign(process.env, { ENGINE_ABLAGE_ORDNER: ablage, ENGINE_HEUTE: '2026-11-12', ENGINE_NICHT_OEFFNEN: '1' });
const P = await import('../werkzeuge/post.mjs');
const S = await import('../werkzeuge/suche.mjs');
test.after(() => rmSync(tmp, { recursive: true, force: true }));

const neu = (ordner, id, o) => { mkdirSync(join(ablage, ordner, id), { recursive: true }); writeFileSync(join(ablage, ordner, id, 'posten.json'), JSON.stringify({ quelle: 'brief', stand: 'gelesen', ...o })); };
const rechnung = (betrag, faellig, extra = {}) => ({ was: 'Rechnungsbetrag', betrag, faellig, art: 'rechnung', ...extra });
for (const o of ['Rechnungen', 'Verträge', 'Behörden', 'Verdächtig', 'Wohnung Top 7', 'Steuer 2025']) mkdirSync(join(ablage, o), { recursive: true });
neu('Rechnungen', 'A Internet Oktober', { titel: 'Rechnung Internet Oktober', absender: 'Netzwelt', art: 'rechnung', datum: '2026-10-28', eingang: '2026-10-28T09:00', betraege: [rechnung(39.9, '2026-11-10')], text: 'Grundentgelt Oktober 39,90 €' });
neu('Rechnungen', 'B Internet September', { titel: 'Rechnung Internet September', absender: 'Netzwelt', art: 'rechnung', datum: '2026-09-28', eingang: '2026-09-28T09:00', stand: 'erledigt', betraege: [rechnung(39.9, '2026-10-10')], text: 'Grundentgelt September' });
neu('Rechnungen', 'C Internet 2025', { titel: 'Rechnung Internet Dezember 2025', absender: 'Netzwelt', art: 'rechnung', datum: '2025-12-28', eingang: '2025-12-28T09:00', betraege: [rechnung(39.9, '2026-01-10')], text: 'Grundentgelt Dezember' });
neu('Verdächtig', 'D Gefälscht', { titel: 'Rechnung Netzwelt dringend', absender: 'Netzwelt', art: 'betrug', verdacht: 'Absender passt nicht zur Adresse', datum: '2026-11-09', eingang: '2026-11-09T09:00', betraege: [rechnung(999, '2026-11-13')], text: 'Zahlen Sie sofort 999,00 €' });
neu('Rechnungen', 'E Doppelt Original', { titel: 'Rechnung Wasserwerk', absender: 'Wasserwerk', art: 'rechnung', datum: '2026-11-01', eingang: '2026-11-01T09:00', sha256: 'a'.repeat(64), betraege: [rechnung(20, '2026-12-01')], text: 'Wasser 20,00 €' });
neu('Rechnungen', 'F Doppelt Kopie', { titel: 'Rechnung Wasserwerk', absender: 'Wasserwerk', art: 'rechnung', datum: '2026-11-01', eingang: '2026-11-02T09:00', sha256: 'a'.repeat(64), doppelt: { ordner: 'Rechnungen', id: 'E Doppelt Original' }, betraege: [rechnung(20, '2026-12-01')], text: 'Wasser 20,00 €' });
neu('Rechnungen', 'G Schweiz', { titel: 'Rechnung Bergbahn', absender: 'Bergbahn AG', art: 'rechnung', datum: '2026-11-02', eingang: '2026-11-02T09:00', betraege: [rechnung(100, '2026-12-02', { waehrung: 'CHF' })], text: 'Tageskarte 100 CHF' });
neu('Rechnungen', 'H Strom', { titel: 'Rechnung Strom groß', absender: 'Stadtwerke Talheim', art: 'rechnung', datum: '2026-11-05', eingang: '2026-11-05T09:00', betraege: [rechnung(150, '2026-11-13')], text: 'Strom Oktober 150,00 €' });
neu('Behörden', 'I Finanzamt', { titel: 'Finanzamt Bescheid', absender: 'Finanzamt Salzach-Mitte', art: 'behoerde', datum: '2026-11-04', eingang: '2026-11-04T09:00', fristen: [{ was: 'Einspruch', datum: '2026-11-20' }], text: 'Einspruch bis 20.11.2026' });
neu('Verträge', 'J Mietvertrag', { titel: 'Mietvertrag Wohnung Top 7', absender: 'Hausverwaltung Gruber', art: 'vertrag', datum: '2023-03-01', eingang: '2023-03-01T09:00', betraege: [{ was: 'Hauptmietzins', betrag: 742, art: 'laufend', rhythmus: 'monatlich' }],
  text: `[Seite 1]\nZwischen der Hausverwaltung und Herrn Mustermann gilt folgender Mietvertrag über die Wohnung Top 7.\n[Seite 2]\nDie Aufteilung erfolgt gemäß § 5 des Mietvertrags vom 01.03.2023.\n${'Lange Zeile mit Füllwörtern '.repeat(10)}am Ende steht Mietvertragsende.` });
neu('Steuer 2025', 'K Unterlagen', { titel: 'Unterlagen für die Veranlagung', absender: 'Mag. Lindner', art: 'behoerde', datum: '2026-11-10', eingang: '2026-11-10T09:00', text: 'Belege zur Arbeitnehmerveranlagung' });
writeFileSync(join(ablage, 'Rechnungen', 'Scan Abfall Straße.txt'), 'Müllabfuhr Straße Frühjahr');

const sa = (q, h = '2026-11-12') => S.satzLesen(q, { heute: h, ordner: ['Rechnungen', 'Wohnung Top 7', 'Steuer 2025', 'Verträge'] });

test('Satz → Filter: Art, Absender, Jahr und Monat, ohne Modell', () => {
  const a = sa('Rechnungen von Netzwelt aus 2026');
  assert.deepEqual([a.art, a.absender, a.von, a.bis, a.worte], [['rechnung'], 'Netzwelt', '2026-01-01', '2026-12-31', []]);
  const b = sa('Verträge von der Hausverwaltung Gruber im Oktober');
  assert.deepEqual([b.art, b.absender, b.von, b.bis], [['vertrag'], 'Hausverwaltung Gruber', '2026-10-01', '2026-10-31']);
  assert.deepEqual([sa('im Dezember').von, sa('im Dezember').bis], ['2025-12-01', '2025-12-31'], '„im Dezember“ im November ist der Dezember des Vorjahres');
  assert.deepEqual([sa('im Februar 2028').von, sa('im Februar 2028').bis], ['2028-02-01', '2028-02-29'], 'Schaltjahr');
  assert.deepEqual([sa('Post letztes Jahr').von, sa('Post dieses Jahr').bis], ['2025-01-01', '2026-12-31']);
  assert.deepEqual([sa('Behörde, Mietverträge').art, sa('Mietverträge').worte], [['behoerde'], ['mietvertrage']], '„Mietverträge“ ist kein Art-Wort (Wort ohne Umlautpunkte, wie im Index)');
  assert.deepEqual([sa('Talbank').art, sa('Bank').art], [[], ['bank']], '„Bank“ nur als ganzes Wort');
  assert.deepEqual(sa('zeige mir alle Verträge und Abos').art, ['vertrag']);
});
test('Satz → Filter: Fälligkeit und Beträge, Wochen aus dem Kalender', () => {
  const f = sa('diese Woche fällig');
  assert.deepEqual([f.faellig_von, f.faellig_bis], ['2026-11-09', '2026-11-15'], 'Do 12.11.: die Woche geht von Mo bis So');
  assert.deepEqual([sa('nächste Woche fällig').faellig_von, sa('nächste Woche fällig').faellig_bis], ['2026-11-16', '2026-11-22']);
  assert.deepEqual([sa('fällig morgen').faellig_von, sa('Rechnungen in 5 Tagen fällig').faellig_bis], ['2026-11-13', '2026-11-17']);
  assert.deepEqual([sa('überfällig').faellig_von, sa('überfällige Rechnungen').faellig_bis], [null, '2026-11-11']);
  assert.deepEqual([sa('diesen Monat fällig').faellig_von, sa('diesen Monat fällig').faellig_bis], ['2026-11-01', '2026-11-30']);
  assert.deepEqual([sa('über 100 €').betrag_min, sa('mehr als 1.234,50 Euro').betrag_min, sa('unter 50 €').betrag_max, sa('ab 20 €').betrag_min, sa('bis 99,5 €').betrag_max], [10001, 123451, 4999, 2000, 9950]);
  assert.deepEqual([sa('über 2026').betrag_min, sa('ab 2026').von, sa('ab 2026').betrag_min], [null, '2026-01-01', null], '„über 2026“ ist kein Betrag');
  const g = sa('Rechnungen über 100 € diese Woche fällig');
  assert.deepEqual([g.art, g.betrag_min, g.faellig_von, g.worte], [['rechnung'], 10001, '2026-11-09', []]);
});
test('Satz → Filter: Ordner nur mit „in/im“, Rest sind Suchwörter, Leeres bleibt leer', () => {
  const a = sa('Mietvertrag in Wohnung Top 7');
  assert.deepEqual([a.ordner, a.worte], ['Wohnung Top 7', ['mietvertrag']]);
  const b = sa('Unterlagen im Ordner Steuer 2025'); assert.deepEqual([b.ordner, b.worte, b.von], ['Steuer 2025', ['unterlagen'], null], '„2025“ im Ordnernamen ist kein Jahr');
  assert.equal(sa('Rechnungen').ordner, null, '„Rechnungen“ allein ist die Art, nicht der Ordner');
  assert.deepEqual(sa('  der  die das ').worte, []);
  assert.equal(S.suchenSatz('').anzahl, 0); assert.equal(S.suchenSatz('x').treffer.length, 0);
  const chips = S.chipsVon(sa('Rechnungen von Netzwelt aus 2026'));
  assert.deepEqual(chips.map((c) => [c.name, c.wert]), [['Art', 'Rechnung'], ['Absender', 'Netzwelt'], ['Zeitraum', '01.01.2026–31.12.2026']]);
});

test('Wortsuche: Wortformen, Akzente, alle Wörter, Sonderzeichen', () => {
  const ids = (q, o) => S.suchenSatz(q, o).treffer.map((t) => t.id);
  assert.deepEqual(ids('Mietvertrags'), ['J Mietvertrag'], '„Mietvertrags“ findet „Mietvertrag“ und „Mietvertrags“');
  assert.deepEqual(ids('Mietverträge'), ['J Mietvertrag'], '„Mietverträge“ findet „Mietvertrag“');
  assert.deepEqual(ids('mietvertrag'), ['J Mietvertrag']);
  assert.deepEqual(ids('muellabfuhr'), [], '„ue“ ist nicht „ü“ (kein geratenes Umschreiben)');
  assert.deepEqual(ids('Müllabfuhr Strasse'), [], 'ß ist nicht ss');
  assert.deepEqual(ids('mullabfuhr straße'), ['Scan Abfall Straße.txt'], 'ohne Umlautpunkte findet es auch (Index und Anfrage gleich gefaltet)');
  assert.deepEqual(ids('Müllabfuhr Straße'), ['Scan Abfall Straße.txt'], 'lose Dateien: Text');
  assert.deepEqual(ids('Abfall'), ['Scan Abfall Straße.txt'], 'lose Dateien: Dateiname');
  assert.deepEqual(ids('Mietvertrag Gärtnerei'), [], 'alle Wörter müssen vorkommen');
  for (const q of ['a"b', '"', 'OR AND NOT', '*', 'NEAR(', 'x:y', '\'; DROP TABLE fts; --']) assert.doesNotThrow(() => S.suchenSatz(q), `FTS-Sonderzeichen: ${q}`);
  assert.deepEqual(ids('Netzwelt', { grenze: 2 }).length, 2); assert.equal(S.suchenSatz('Netzwelt', { grenze: 2 }).abgeschnitten, true);
});

test('Fundstellen: Zeile, Seite, Ausschnitt und Markierung stimmen mit dem Text überein', () => {
  const t = S.suchenSatz('Mietvertrags').treffer[0], f = t.fundstellen;
  assert.equal(f[0].feld, 'titel'); assert.equal(f[0].ausschnitt.slice(f[0].von, f[0].bis), 'Mietvertrag');
  const text = f.filter((x) => x.feld === 'text');
  assert.deepEqual(text.map((x) => [x.zeile, x.seite, x.ausschnitt.slice(x.von, x.bis)]), [[2, 1, 'Mietvertrag'], [4, 2, 'Mietvertrags'], [5, 2, 'Mietvertragsende']], 'Zeile ab 1, Seite aus „[Seite n]“; Wortanfang, nicht mitten im Wort');
  const lang = text.at(-1); assert.ok(lang.ausschnitt.startsWith('… '), 'lange Zeile: Ausschnitt mit „…“'); assert.ok(lang.ausschnitt.length < 160); assert.deepEqual(lang.marken[0], [lang.von, lang.bis]);
  assert.equal(S.suchenSatz('Wasser').treffer.find((x) => x.id.startsWith('E')).fundstellen.find((x) => x.feld === 'text').seite, null, 'ohne Seitenmarken keine Seite');
  assert.deepEqual(S.suchenSatz('Rechnungen').treffer[0].fundstellen, [], 'nur Filter: keine Fundstelle');
  assert.equal(S.suchenSatz('Einspruch').treffer[0].fundstellen.filter((x) => x.feld === 'text').length, 1);
});

test('Summen in Cent: Verdächtiges und Doppeltes zählen nicht, fremde Währung nicht in Euro', () => {
  const a = S.suchenSatz('Rechnungen aus 2026');
  assert.equal(a.anzahl, 6); assert.deepEqual(a.summe, { cent: 3990 + 3990 + 2000 + 15000, anzahl: 4, ohne: { verdaechtig: 0, doppelt: 1, fremde_waehrung: 1 } });
  assert.deepEqual(a.gruppen, [{ art: 'rechnung', name: 'Rechnungen', anzahl: 6, cent: 24980 }]);
  assert.equal(a.treffer.find((t) => t.id === 'F Doppelt Kopie').cent, null); assert.equal(a.treffer.find((t) => t.id === 'F Doppelt Kopie').doppelt, true);
  const n = S.suchenSatz('Netzwelt');
  assert.equal(n.anzahl, 4); const f = n.treffer.find((t) => t.id === 'D Gefälscht');
  assert.deepEqual([f.verdaechtig, f.cent], [true, null]); assert.deepEqual(n.summe, { cent: 3 * 3990, anzahl: 3, ohne: { verdaechtig: 1, doppelt: 0, fremde_waehrung: 0 } });
  assert.ok(n.gruppen.some((g) => g.art === 'betrug' && g.cent === null), 'Gruppe der Fälschung hat keine Summe');
  assert.deepEqual(S.suchenSatz('Rechnungen über 100 €').treffer.map((t) => t.id), ['H Strom'], 'über 100 €: Strom (150); CHF 100 ist nicht über 100, die Fälschung hat die Art „Betrug“');
});
test('Filter: Zeitraum, Fälligkeit (ohne Verdächtiges und Erledigtes), Ordner, Absender, ausdrückliche Filter gehen vor', () => {
  const ids = (q, o) => S.suchenSatz(q, o).treffer.map((t) => t.id).sort();
  assert.deepEqual(ids('Netzwelt aus 2025'), ['C Internet 2025']);
  assert.deepEqual(ids('diese Woche fällig'), ['A Internet Oktober', 'H Strom'], 'Fälligkeit 10.11. (Oktober-Rechnung, noch offen) und 13.11. (Strom); die Fälschung am 13.11. nicht; die erledigte nicht');
  assert.deepEqual(ids('nächste Woche fällig'), ['I Finanzamt'], 'Fristen zählen wie Zahlungen');
  assert.deepEqual(ids('überfällig'), ['A Internet Oktober', 'C Internet 2025'], 'offen und vorbei: Oktober- und Dezember-Rechnung (nicht die erledigte, nicht die Fälschung)');
  assert.deepEqual(ids('von Hausverwaltung'), ['J Mietvertrag']); assert.deepEqual(ids('Strom in Rechnungen'), ['H Strom']);
  assert.deepEqual(ids('Unterlagen im Ordner Steuer 2025'), ['K Unterlagen']);
  const r = S.suchenSatz('Rechnungen von Netzwelt', { filter: { art: 'vertrag' } }); assert.deepEqual(r.filter.art, ['vertrag'], 'ausdrücklicher Filter ersetzt den aus dem Satz');
  const roh = S.suchenSatz('Rechnungen', { roh: true, filter: { absender: 'Netzwelt' } }); assert.deepEqual([roh.filter.worte, roh.filter.art], [['rechnungen'], []], 'roh: der Text sind nur Wörter');
  assert.equal(S.suchenSatz('Rechnungen', { filter: { bis: '2025-12-31' } }).anzahl, 1);
});

test('Index: neu gebaut, wenn sich die Ablage ändert; große Ablage', () => {
  assert.equal(S.suchenSatz('Quartalsbericht').anzahl, 0);
  neu('Behörden', 'L Neu', { titel: 'Quartalsbericht', art: 'behoerde', eingang: '2026-11-12T10:00', text: 'x' });
  P.ordnerNeu('Merker');
  assert.equal(S.suchenSatz('Quartalsbericht').anzahl, 1, 'neuer Posten nach einer Änderung gefunden');
  assert.ok(S.indexStand().posten >= 12);
});

test('Gesicherte Suchen: ablegen, zählen, überschreiben, entfernen, ungültige Eingaben', () => {
  assert.deepEqual(S.gesichertListe(), []);
  const a = S.gesichertAblegen({ name: 'Rechnungen 2026', q: 'Rechnungen aus 2026', satz: true });
  const b = S.gesichertAblegen({ name: 'Diese Woche fällig', q: 'diese Woche fällig', satz: true });
  S.gesichertAblegen({ name: 'Netzwelt (Chips)', q: 'Netzwelt', satz: false, filter: { worte: ['internet'], art: ['rechnung'], von: '2026-01-01', bis: '2026-12-31', unbekannt: 1, absender: 'Netzwelt' } });
  assert.deepEqual(S.gesichertListe().map((s) => [s.name, s.anzahl]), [['Rechnungen 2026', 6], ['Diese Woche fällig', 2], ['Netzwelt (Chips)', 2]]);
  assert.equal(S.gesichertAblegen({ name: 'rechnungen 2026', q: 'Rechnungen aus 2026' }).ueberschrieben, true, 'gleicher Name überschreibt');
  assert.equal(S.gesichertListe().length, 3);
  assert.deepEqual(JSON.parse(readFileSync(join(ablage, '.suchen.json'), 'utf8')).suchen.map((s) => s.name), ['rechnungen 2026', 'Diese Woche fällig', 'Netzwelt (Chips)']);
  assert.throws(() => S.gesichertAblegen({ name: '', q: 'x' }), /Name/); assert.throws(() => S.gesichertAblegen({ name: 'leer', q: '' }), /nichts zu sichern/);
  assert.deepEqual(S.gesichertWeg(b.id), { weg: b.id }); assert.throws(() => S.gesichertWeg(b.id), /nicht mehr/); assert.equal(S.gesichertListe().length, 2);
  assert.ok(a.id);
});

test('Schnittstelle: Parameter, Antwortfelder für Agenten', () => {
  const q = (s) => S.sucheApi(new URLSearchParams(s), 'suche');
  const r = q('q=Rechnungen%20von%20Netzwelt%20aus%202026');
  assert.deepEqual(Object.keys(r), ['q', 'heute', 'filter', 'chips', 'anzahl', 'abgeschnitten', 'gruppen', 'summe', 'treffer']);
  assert.deepEqual(Object.keys(r.filter), ['worte', 'ordner', 'art', 'absender', 'von', 'bis', 'faellig_von', 'faellig_bis', 'betrag_min', 'betrag_max']);
  assert.deepEqual(Object.keys(r.treffer[0]), ['ordner', 'id', 'titel', 'absender', 'art', 'art_name', 'quelle', 'eingang', 'datum', 'stand', 'lose', 'verdaechtig', 'doppelt', 'cent', 'rang', 'passt', 'fundstellen']);
  assert.equal(q('q=Mietvertrag&roh=1&art=vertrag').anzahl, 1, 'roh + ausdrücklicher Filter');
  assert.equal(q('q=&ordner=Verdächtig&von=2026-11-01').anzahl, 1); assert.equal(q('q=&betrag_min=90000').anzahl, 1, 'Betrag in Cent: nur die Fälschung (999 €)');
  assert.equal(q('q=&faellig_von=2026-11-13&faellig_bis=2026-11-13').anzahl, 1, 'Strom; die Fälschung am selben Tag zählt nicht');
  assert.deepEqual(q('q=Netzwelt&grenze=1').treffer.length, 1);
  assert.deepEqual(S.sucheApi(new URLSearchParams(), 'suchen-gesichert'), { suchen: S.gesichertListe() });
  assert.deepEqual(P.suchen('mietvertrag'), [{ ordner: 'Verträge', id: 'J Mietvertrag' }], 'post.mjs: suchen() gibt nur { ordner, id }');
});
