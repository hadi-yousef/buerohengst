import { test } from 'node:test';
import assert from 'node:assert/strict';
import { betraegeImText, betragBelegt, ohneKennungen } from '../werkzeuge/sachbearbeitung.mjs';

const RECHNUNG = [
  'Von: Kfz-Werkstatt Huber GmbH, Hauptstraße 12, 4020 Linz',
  'Rechnung Nr. 2026-4471 vom 05.11.2026, Kundennummer: 104233',
  'Tel. +43 732 123 456, UID: ATU12345678',
  'Service inkl. Ölwechsel: € 312,00 brutto (inkl. 20 % USt.)',
  'Zahlbar innerhalb von 14 Tagen auf IBAN AT15 3920 0000 0441 2345.',
].join('\n');

test('Kennungen sind kein Beleg für einen Betrag', () => {
  for (const falsch of [4471, 2026, 104233, 4020, 732, 123456, 3920, 441, 2345, 20, 14, 5.11, 12345678])
    assert.equal(betragBelegt(falsch, RECHNUNG).ok, false, `${falsch} ist eine Kennung, kein Betrag`);
  assert.equal(betragBelegt(312, RECHNUNG).ok, true, 'der echte Betrag bleibt belegt');
  assert.ok(ohneKennungen(RECHNUNG).includes('312,00'), 'Beträge bleiben im Text');
});

test('Summen nur aus Geldbeträgen, nicht aus Nummern und Mengen', () => {
  assert.equal(betragBelegt(2026 + 4471, RECHNUNG).ok, false, 'Summe aus zwei Kennungen');
  assert.equal(betragBelegt(312 + 12, RECHNUNG).ok, false, 'Betrag plus Hausnummer');
  assert.deepEqual(betragBelegt(54.9, 'Rechnung 49,90 zuzüglich Mahngebühr 5,00'), { ok: true, summe: [4990, 500] });
  assert.equal(betragBelegt(345.5, 'Miete 300 Euro\nBetriebskosten 45,50').ok, true, 'ganze Zahl neben „Euro“ zählt als Geld');
  assert.equal(betragBelegt(303, 'Miete 300 Euro, 3 Zimmer').ok, false, 'Zimmerzahl ist kein Geld');
});

test('Cent hochgestellt oder in der nächsten Zeile gehören zur Zahl davor', () => {
  assert.equal(betragBelegt(1.51, 'Angebot\n€ 1,\n51\nje Stück').ok, true, 'Cent in der nächsten Zeile');
  assert.equal(betragBelegt(12.99, 'Preis 12⁹⁹ €').ok, true, 'hochgestellte Cent');
  assert.equal(betragBelegt(1.51, 'nur 1,⁵¹ €').ok, true, 'hochgestellte Cent nach dem Komma');
});

test('Bisherige Schreibweisen bleiben belegt', () => {
  const m = betraegeImText('Rechnungsbetrag € 87,40\nArtikel   4,99   9,98\nGesamt 1.180,00 EUR, Leer 1 250,50, ganz 312,- und 30 Euro');
  assert.deepEqual([8740, 499, 998, 118000, 125050, 31200, 3000].map((c) => m.has(c)), Array(7).fill(true));
  assert.equal(betragBelegt(87.4, 'Rechnungsbetrag: € 87,40 bis 28.11.2026 auf IBAN AT26 1234 5000 0011 8842').ok, true);
  assert.equal(betragBelegt(1180, 'Kaution 1.180 Euro').ok, true);
});

test('Betrag nach einem Monatsnamen oder einem Datum ohne Jahr bleibt belegt (Prüfbericht 13.11.2026, Fund Nr. 5)', () => {
  assert.equal(betragBelegt(1180, 'Miete Dezember 1180,00 EUR').ok, true);
  assert.equal(betragBelegt(3200, 'Honorar Oktober 3200,00 EUR netto').ok, true);
  assert.equal(betragBelegt(1180, 'Rechnung vom 01.12. 1180,00 EUR').ok, true);
  assert.equal(betragBelegt(2026, 'Rechnung Oktober 2026').ok, false, 'eine Jahreszahl bleibt kein Betrag');
  assert.equal(betragBelegt(2026, 'vom 13. November 2026, Betrag 87,40').ok, false);
});
