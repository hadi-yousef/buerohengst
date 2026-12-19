import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stehtIn } from '../public/post-zeit.js';

const tmp = mkdtempSync(join(tmpdir(), 'fundstelle-'));
process.env.ENGINE_ABLAGE_ORDNER = join(tmp, 'ablage'); process.env.ENGINE_BUEROHENGST_ORDNER = join(tmp, 'g');
const S = await import('../werkzeuge/sachbearbeitung.mjs');
const P = await import('../werkzeuge/post.mjs');
test.after(() => rmSync(tmp, { recursive: true, force: true }));

const BRIEF = ['Finanzamt Talheim', 'Einkommensteuerbescheid 2025', 'Festgesetzte Einkommensteuer 6.412,00', 'Bereits bezahlt 6.000,00',
  'Nachforderung € 412,00', 'zu zahlen bis 11.12.2026', 'Beschwerde möglich bis 1.12.2026'].join('\n');

test('stehtIn: Zahlen nur ganz, Text wie bisher', () => {
  assert.equal(stehtIn('festgesetzteeinkommensteuer6.412,00', '412,00'), false, 'Tausender davor');
  assert.equal(stehtIn('nachforderung€412,00', '412,00'), true);
  assert.equal(stehtIn('summe1412,00€', '412,00'), false, 'Ziffer davor');
  assert.equal(stehtIn('betrag412,005', '412,00'), false, 'Ziffer dahinter');
  assert.equal(stehtIn('412,00.', '412,00'), true, 'Satzende');
  assert.equal(stehtIn('frist11.12.2026', '1.12.2026'), false, 'Datum: Tag 11 ist nicht Tag 1');
  assert.equal(stehtIn('bis1.12.2026', '1.12.2026'), true);
  assert.equal(stehtIn('6.412,00und412,00', '412,00'), true, 'zweites Vorkommen zählt');
  assert.equal(stehtIn('zahlva-2026/88213', 'va-2026/88213'), true, 'Text mit Ziffern am Ende');
});

test('Fundstelle der Nachforderung ist die Zeile mit € 412,00, nicht 6.412,00', async () => {
  const runde = [[['einordnen', { art: 'behoerde', dringlichkeit: 'bald', absender: 'Finanzamt Talheim', kurz: 'Bescheid.', titel: 'Einkommensteuerbescheid 2025' }],
    ['rechnung_erfassen', { aussteller: 'Finanzamt Talheim', betrag: '412,00', waehrung: 'EUR', faellig: '2026-12-11' }],
    ['frist_eintragen', { titel: 'Beschwerdefrist', datum: '2026-12-01', art: 'einspruch' }]], 'Erfasst.'];
  const chat = async (n) => { const a = runde[n.filter((m) => m.role === 'assistant').length] ?? 'Fertig.'; return typeof a === 'string' ? { content: a, tool_calls: [] } : { content: '', tool_calls: a.map(([name, args], i) => ({ id: `t${i}`, name, args })) }; };
  const e = await S.postBearbeiten(BRIEF, { chat, jetzt: new Date(2026, 10, 13, 9, 0) });
  assert.equal(e.rechnungen.length, 1, JSON.stringify(e.hinweise));
  assert.equal(e.rechnungen[0].stelle, 'Nachforderung € 412,00');
  assert.equal(e.rechnungen[0].stelleFaellig, 'zu zahlen bis 11.12.2026');
  assert.equal(e.fristen[0].stelle, 'Beschwerde möglich bis 1.12.2026', '1.12.2026 steckt nicht in 11.12.2026');
});

test('Blatt markiert nur die Zeile mit dem Betrag, nicht die mit 6.412,00', () => {
  const p = { betraege: [{ betrag: 412, stelle: null, iban: null }], fristen: [{ datum: '2026-12-11', stelle: null }], termine: [] };
  const z = P.zeilenMitMarken(BRIEF, p);
  assert.deepEqual(z.filter((x) => x.mark === 'b').map((x) => x.t), ['Nachforderung € 412,00']);
  assert.deepEqual(z.filter((x) => x.mark === 'o').map((x) => x.t), ['zu zahlen bis 11.12.2026']);
});
