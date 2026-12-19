import { mitHuelle, fensterSkript } from './fenster-kopf.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden, chromeBeenden } from './server-ende.mjs';
import { chrome } from '../werkzeuge/plattform.mjs';
const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), tmp = mkdtempSync(join(tmpdir(), 'akten-ui-')), programm = chrome();
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

test('Akten in Chrome: Karten, Zeitstrahl, Vorschlag bestätigen, Steckbrief mit Summe', { skip: !programm && 'Chrome nicht gefunden (CHROME=<Programm>)', timeout: 120000 }, async () => {
  const ablage = join(tmp, 'ablage'); cpSync(join(wurzel, 'tests', 'beispiele', 'post'), ablage, { recursive: true });
  const port = await freierPort(), basis = `http://localhost:${port}`;
  const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env: { ...process.env, PORT: String(port), ENGINE_ABLAGE_ORDNER: ablage, ENGINE_HEUTE: '2026-11-12', ENGINE_NICHT_OEFFNEN: '1',
    ENGINE_DOWNLOADS_ORDNER: join(tmp, 'downloads'), ENGINE_LERNEN_ORDNER: join(tmp, 'lernen'), ENGINE_NOTIZBUECHER_ORDNER: join(tmp, 'lernen', 'notizbuecher'), ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'),
    ENGINE_AUFBAU_ORDNER: join(tmp, 'aufbauten'), ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'),
    ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_BUEROHENGST_ORDNER: join(tmp, 'buerohengst'), ENGINE_BEISPIELE_ORDNER: join(wurzel, 'tests', 'beispiele'),
    } });
  const profil = join(tmp, 'chrome'); mkdirSync(profil);
  const ch = spawn(programm, ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--user-data-dir=${profil}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  let ws;
  try {
    let bereit = false; for (let i = 0; i < 80 && !bereit; i++) { try { bereit = (await (await fetch(`${basis}/api/app/post`)).json()).eingerichtet; } catch { await warte(100); } }
    assert.ok(bereit, 'eigener Server antwortet mit der Ablage');
    let dport; for (let i = 0; i < 100 && !dport; i++) { await warte(100); try { dport = readFileSync(join(profil, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { } }
    let ziel; for (let i = 0; i < 50 && !ziel; i++) { try { ziel = (await (await fetch(`http://127.0.0.1:${dport}/json`)).json()).find((t) => t.type === 'page'); } catch { await warte(100); } }
    assert.ok(ziel, 'Chrome meldet sich');
    ws = new WebSocket(ziel.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
    let nr = 0; const offen = new Map(), fehler = [];
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && offen.has(m.id)) { offen.get(m.id)(m); offen.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') fehler.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); });
    const sende = (method, params = {}) => new Promise((ok) => { const i = ++nr; offen.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
    const js = async (code) => { const r = await sende('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text); return r.result?.result?.value; };
    const bis = (bed, was) => js(`(async()=>{ for(let i=0;i<100;i++){ if(${bed}) return true; await new Promise(r=>setTimeout(r,100)); } return false })()`).then((ok) => assert.ok(ok, was));
    const taste = async (key) => { const code = { ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39 }[key]; for (const t of ['keyDown', 'keyUp']) await sende('Input.dispatchKeyEvent', { type: t, key, code: key, windowsVirtualKeyCode: code }); await warte(250); };
    const zustand = async (z) => { await sende('Page.navigate', { url: `${basis}/app/?bereich=post` }); await bis('window.engineBereit', 'App bereit');
      await js(`localStorage.setItem('engine:post', ${JSON.stringify(JSON.stringify(z))}); localStorage.setItem('engine:bereich', 'post'); true`);
      await sende('Page.navigate', { url: `${basis}/app/?bereich=post` }); await bis(`window.engineBereit && document.querySelector('.ge-feld')`, 'Post geladen'); await warte(400); };
    await sende('Runtime.enable'); await sende('Page.enable');
    await sende('Page.addScriptToEvaluateOnNewDocument', { source: fensterSkript(basis) });
    await sende('Emulation.setFocusEmulationEnabled', { enabled: true });
    await sende('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });

    await zustand({ ansicht: 'alle', darE: 'karten' });
    await bis(`document.querySelector('.ge-ak-karte[data-akte="Steuer 2025"]')`, 'Akten-Karte da');
    assert.match(await js(`document.querySelector('.ge-ak-karte').textContent`), /AKTE.*Steuer 2025/s);
    assert.equal(await js(`!!document.querySelector('.ge-karten .ge-oc[data-o="Steuer 2025"]')`), false, 'die Akte steht nicht noch einmal bei den Ordnern');
    assert.match(await js(`document.querySelector('#links [data-akv]')?.textContent ?? ''`), /Vorschläge\s*2/);
    await js(`document.querySelector('#links [data-akte="Steuer 2025"]').click()`); await bis(`document.querySelector('.ge-ak-schritt')`, 'Zeitstrahl offen');
    assert.match(await js(`document.querySelector('.ge-ak-vor').textContent`), /Gehört das zur Akte „Steuer 2025“\?.*91-123\/4567/s);
    assert.match(await js(`document.querySelector('.ge-ak-r').textContent`), /Summe.*180,00 €/s);
    await js(`document.querySelector('.ge-ak-vor [data-ja]').click()`);
    await bis(`!document.querySelector('.ge-ak-vor') && /592,00/.test(document.querySelector('.ge-ak-r')?.textContent ?? '')`, 'nach dem Ja: Summe 592,00 €');
    const a = await (await fetch(`${basis}/api/app/post/akten`)).json();
    assert.equal(a.akten[0].posten.some((p) => p.id === '2026-11-11 Finanzamt Bescheid 2025'), true);
    assert.equal(await js(`document.querySelectorAll('.ge-ak-e[data-id]').length`), 4);
    assert.deepEqual(fehler, [], 'keine Fehler in der Konsole');
  } finally { try { ws?.close(); } catch { } await chromeBeenden(ch); await serverBeenden(server);
    rmSync(tmp, { recursive: true, force: true }); }
});
