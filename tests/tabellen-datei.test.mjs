import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'tabellen-datei-')), ablage = join(tmp, 'ablage');
cpSync(join(wurzel, 'tests', 'beispiele', 'post'), ablage, { recursive: true });
test.after(() => rmSync(tmp, { recursive: true, force: true }));

const kind = join(tmp, 'kind.mjs');
writeFileSync(kind, `const { tabellenDateiSchreiben } = await import(${JSON.stringify(pathToFileURL(join(wurzel, 'werkzeuge', 'tabellen.mjs')).href)});
let f = 0, erster = ''; for (let i = 0; i < 30; i++) { try { await tabellenDateiSchreiben({ immer: true }); } catch (e) { f++; erster ||= e.code + ' ' + e.message; } }
console.log(JSON.stringify({ f, erster }));\n`);
const lauf = () => new Promise((ok, nein) => {
  const k = spawn(process.execPath, [kind], { env: { ...process.env, ENGINE_ABLAGE_ORDNER: ablage, ENGINE_BUEROHENGST_ORDNER: join(tmp, 'g') }, stdio: ['ignore', 'pipe', 'inherit'] });
  let t = ''; k.stdout.on('data', (d) => { t += d; }); k.on('error', nein); k.on('close', () => { try { ok(JSON.parse(t.trim().split('\n').pop())); } catch (e) { nein(new Error(`Kind ohne Ergebnis: ${t}`)); } });
});

test('Vier Prozesse schreiben Tabellen.xlsx zugleich: kein Fehler, ganze Datei, keine Reste', { timeout: 120000 }, async () => {
  const r = await Promise.all([lauf(), lauf(), lauf(), lauf()]);
  assert.deepEqual(r.map((x) => x.f), [0, 0, 0, 0], r.map((x) => x.erster).filter(Boolean)[0]);
  const x = readFileSync(join(ablage, 'Tabellen.xlsx'));
  assert.deepEqual([...x.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04], 'Excel-Datei (ZIP) beginnt richtig');
  assert.deepEqual([...x.subarray(x.length - 22, x.length - 18)], [0x50, 0x4b, 0x05, 0x06], 'und endet mit dem Verzeichnis des ZIP');
  assert.deepEqual(readdirSync(ablage).filter((n) => n.endsWith('.neu')), [], 'keine Zwischendatei bleibt liegen');
});
