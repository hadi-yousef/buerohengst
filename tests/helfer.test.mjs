import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { istMac } from '../werkzeuge/plattform.mjs';
import { bildTextProbe, erkennungBeenden, erkennungLaeuft, helferPfad, textErkennen } from '../werkzeuge/helfer.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'buerohengst-helfer-'));
after(() => { erkennungBeenden(); rmSync(tmp, { recursive: true, force: true }); });
const mac = { skip: istMac ? false : 'nur am Mac' };

const RECHNUNG = 'Wasserwerk Talheim\nPosten Trinkwasser\t€ 64,20\nIBAN AT61 1904 3002 3457 3201\nzahlbar bis 30.11.2026';

test('Helfer wird gebaut, der zweite Aufruf baut nicht neu', mac, async () => {
  const [a, b] = await Promise.all([helferPfad(), helferPfad()]);
  assert.equal(a, b);
  assert.ok(existsSync(a));
  const t1 = statSync(a).mtimeMs;
  assert.equal(await helferPfad(), a);
  assert.equal(statSync(a).mtimeMs, t1, 'nicht neu gebaut');
});

test('Probebild: Wasserwerk, Betrag und Datum werden erkannt, Spalten bleiben in einer Zeile', mac, async () => {
  const bild = join(tmp, 'rechnung.png');
  await bildTextProbe(bild, 900, 300, RECHNUNG);
  const r = await textErkennen(bild);
  assert.equal(r.breite, 900); assert.equal(r.hoehe, 300);
  assert.match(r.text, /Wasserwerk/);
  assert.match(r.text, /64,20/);
  assert.match(r.text, /30\.11\.2026/);
  const spalten = r.zeilen.find((z) => /Trinkwasser/.test(z.text));
  assert.ok(spalten, 'Zeile mit Posten gefunden');
  assert.match(spalten.text, /Trinkwasser {3}€? ?64,20/, `Spaltenlücke: ${JSON.stringify(spalten.text)}`);
  assert.equal(r.zeilen.filter((z) => /64,20/.test(z.text)).length, 1, 'Betrag steht nur in einer Zeile');
  const ys = r.zeilen.map((z) => z.y);
  assert.deepEqual(ys, [...ys].sort((p, q) => p - q));
  for (const z of r.zeilen) assert.ok(z.b > 0 && z.h > 0 && z.sicher > 0 && z.sicher <= 1);
});

test('Handyfoto: gedrehtes Bild mit EXIF-Ausrichtung wird aufrecht gelesen', mac, async () => {
  const quer = join(tmp, 'quer.jpg'), foto = join(tmp, 'foto.jpg');
  await bildTextProbe(join(tmp, 'gerade.png'), 900, 300, RECHNUNG);
  assert.equal(spawnSync('/usr/bin/sips', ['-s', 'format', 'jpeg', '-r', '270', join(tmp, 'gerade.png'), '--out', quer], { stdio: 'ignore' }).status, 0);
  const jpeg = readFileSync(quer);
  assert.equal(jpeg.readUInt16BE(0), 0xFFD8);
  const tiff = Buffer.from([0x4D, 0x4D, 0x00, 0x2A, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0, 0, 0]);
  const exif = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const app1 = Buffer.concat([Buffer.from([0xFF, 0xE1, (exif.length + 2) >> 8, (exif.length + 2) & 0xFF]), exif]);
  writeFileSync(foto, Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]));
  const r = await textErkennen(foto);
  assert.equal(r.breite, 900, 'aufrechte Breite'); assert.equal(r.hoehe, 300);
  assert.match(r.text, /Wasserwerk/);
  assert.match(r.text, /30\.11\.2026/);
});

test('Kaputte Datei und fehlende Datei geben einen Fehler, der nächste Aufruf geht wieder', mac, async () => {
  const kaputt = join(tmp, 'kaputt.png');
  writeFileSync(kaputt, 'das ist kein Bild');
  await assert.rejects(textErkennen(kaputt), /Bild nicht lesbar|gescheitert/);
  await assert.rejects(textErkennen(join(tmp, 'gibt-es-nicht.png')), /Bild nicht lesbar|gescheitert/);
  const bild = join(tmp, 'danach.png');
  await bildTextProbe(bild, 600, 120, 'Mahnung Nr. 17');
  assert.match((await textErkennen(bild)).text, /Mahnung/);
});

test('Mehrere Anfragen gleichzeitig werden der Reihe nach beantwortet; nach Beenden startet der Prozess neu', mac, async () => {
  const a = join(tmp, 'a.png'), b = join(tmp, 'b.png');
  await bildTextProbe(a, 600, 120, 'Stromnetz Neustadt');
  await bildTextProbe(b, 600, 120, 'Kundennummer 4711');
  const [ra, rb] = await Promise.all([textErkennen(a), textErkennen(b)]);
  assert.match(ra.text, /Stromnetz/); assert.match(rb.text, /4711/);
  assert.ok(erkennungLaeuft());
  erkennungBeenden();
  assert.ok(!erkennungLaeuft());
  assert.match((await textErkennen(a)).text, /Stromnetz/);
  await assert.rejects(textErkennen(a, { ms: 1 }), /Zeitlimit/);
  assert.match((await textErkennen(b)).text, /4711/);
});

test('Nach den Tests läuft kein Erkennungs-Prozess mehr', async () => {
  erkennungBeenden();
  assert.ok(!erkennungLaeuft());
});
