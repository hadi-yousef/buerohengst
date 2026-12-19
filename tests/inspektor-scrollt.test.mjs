import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chrome } from '../werkzeuge/plattform.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), programm = chrome();

test('Inspektor der Assets: Zeilen und Blöcke behalten ihre Höhe, wenn der Inhalt länger ist als das Fenster', { skip: !programm && 'Chrome nicht gefunden (CHROME=<Programm>)', timeout: 60000 }, () => {
  const t = mkdtempSync(join(tmpdir(), 'inspektor-'));
  try {
    const css = ['engine.css', 'assets.css', 'vorlage.css'].map((d) => `<link rel="stylesheet" href="${pathToFileURL(join(wurzel, 'public', d))}">`).join('');
    const seite = `<!doctype html><html><head>${css}<style>body{height:300px;margin:0}#box{display:flex;flex-direction:column;height:300px;width:320px}</style></head><body><div id="box"><div class="ins bib-ins" id="i"></div></div><script>
const i = document.getElementById('i');
i.innerHTML = Array.from({ length: 12 }, (_, n) => '<div class="zeile"><span>Zeile ' + n + '</span><span class="w">Wert</span></div><div id="z' + n + '" style="height:40px"></div>').join('');
setTimeout(() => document.body.setAttribute('data-h', Math.round(document.getElementById('z0').getBoundingClientRect().height)), 300);
</script></body></html>`;
    writeFileSync(join(t, 'seite.html'), seite);
    const r = spawnSync(programm, ['--headless=new', '--mute-audio', '--disable-gpu', '--allow-file-access-from-files', `--user-data-dir=${join(t, 'profil')}`, '--virtual-time-budget=2000', '--dump-dom', pathToFileURL(join(t, 'seite.html')).href], { encoding: 'utf8', timeout: 45000 });
    assert.equal(r.stdout.match(/data-h="(\d+)"/)?.[1], '40', 'Block im Inspektor behält 40 px');
  } finally { rmSync(t, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
});
