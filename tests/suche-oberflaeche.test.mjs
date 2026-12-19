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

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), tmp = mkdtempSync(join(tmpdir(), 'post-ui-')), programm = chrome();
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

test('Suche in Chrome: Suchfeld, Fundstellen blättern, ⌘F, Chips, gesicherte Suche', { skip: !programm && 'Chrome nicht gefunden (CHROME=<Programm>)', timeout: 120000 }, async () => {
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

    const tippen = (sel, text) => js(`(()=>{ const i=document.querySelector(${JSON.stringify(sel)}); i.focus(); i.value=${JSON.stringify(text)}; i.dispatchEvent(new Event('input',{bubbles:true})); return true })()`);
    const taste2 = (key, extra = {}) => js(`document.dispatchEvent(new KeyboardEvent('keydown',${JSON.stringify({ key, bubbles: true, cancelable: true, ...extra })})); true`);
    const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? ''`);
    await sende('Runtime.enable'); await sende('Page.enable'); await sende('Emulation.setFocusEmulationEnabled', { enabled: true });
    await sende('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
    await zustand({ ansicht: 'alle' });

    await tippen('#p-suche', 'Stadtwerke'); await bis(`document.querySelectorAll('.ge-sz').length >= 1`, 'Treffer erscheinen');
    assert.match(await text('.ge-pfad b'), /Suche „Stadtwerke“/);
    assert.ok(await js(`document.querySelectorAll('.ge-sz .f mark.s').length >= 1`), 'Fundstelle in der Liste markiert');
    await js(`document.querySelector('.ge-sz[data-id*="Stadtwerke Strom"]').click()`);
    await bis(`document.querySelectorAll('.ge-sblatt mark.s').length >= 2`, 'Schriftstück rechts mit mindestens zwei Markierungen');
    assert.match(await text('#s-nr'), /Fundstelle 1 von \d+/);
    const vorher = await js(`[...document.querySelectorAll('.ge-sblatt mark.s')].findIndex((m) => m.classList.contains('jetzt'))`);
    await js(`document.querySelector('[data-fvor="1"]').click()`);
    assert.notEqual(await js(`[...document.querySelectorAll('.ge-sblatt mark.s')].findIndex((m) => m.classList.contains('jetzt'))`), vorher, 'Blättern springt zur nächsten Fundstelle');
    assert.match(await text('#s-nr'), /Fundstelle 2 von/);
    await taste('ArrowDown');
    await tippen('#p-suche', 'Rechnungen aus 2026'); await bis(`document.querySelectorAll('.ge-sl .ge-sq-chip').length === 2`, 'Chips Art und Zeitraum in der Ansicht');
    const n1 = await js(`document.querySelectorAll('.ge-sz').length`);
    await js(`[...document.querySelectorAll('.ge-sl [data-chipweg]')].find((b) => b.dataset.chipweg === 'von,bis').click()`);
    await bis(`document.querySelectorAll('.ge-sl .ge-sq-chip').length === 1`, 'Zeitraum-Chip entfernt'); assert.ok(await js(`document.querySelectorAll('.ge-sz').length`) >= n1, 'ohne Zeitraum nicht weniger Treffer');
    await js(`document.getElementById('p-suche').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await bis(`!document.querySelector('.ge-sz') && document.querySelector('.ge-karten, .ge-liste')`, 'Esc: zurück zur Übersicht');

    await taste2('f', { metaKey: true }); await bis(`document.querySelector('.ge-sq')`, '⌘F öffnet die schnelle Suche');
    assert.equal(await js(`document.activeElement === document.querySelector('.ge-sq input')`), true, 'Fokus im Suchfeld');
    await tippen('.ge-sq input', 'Rechnungen aus 2026'); await bis(`document.querySelector('.ge-sq-z') && document.querySelector('.ge-sq-vor .ge-papier')`, 'Treffer und Vorschau');
    const chips = await js(`[...document.querySelectorAll('.ge-sq-chip:not(.leer)')].map((c) => c.textContent.trim().replace(/\\s+/g,' '))`);
    assert.ok(chips.some((c) => /^ArtRechnung/.test(c)) && chips.some((c) => /^Zeitraum01\.01\.2026–31\.12\.2026/.test(c)), `Chips: ${chips}`);
    assert.match(await text('.ge-sq-gr b'), /zusammen [\d.]+,\d\d €/, 'Summe der Gruppe');
    const erster = await text('.ge-sq-z.on b'); await taste2('ArrowDown');
    assert.notEqual(await text('.ge-sq-z.on b'), erster, 'Pfeil ab wählt den nächsten Treffer');
    await js(`document.querySelector('.ge-sq [data-chipweg="von,bis"]').click()`); await bis(`!document.querySelector('.ge-sq [data-chipweg="von,bis"]')`, 'Zeitraum-Chip entfernt');
    await tippen('.ge-sq input', 'Rechnungen und Behörden'); await bis(`document.querySelectorAll('.ge-sq-gr').length >= 2`, 'Treffer nach Art gruppiert');
    await tippen('.ge-sq input', 'Rechnungen aus 2026'); await bis(`document.querySelector('.ge-sq-z')`, 'wieder Treffer');
    await taste2('s', { metaKey: true }); await bis(`document.querySelector('.web-blatt')`, '⌘S öffnet das Blatt „Als gesicherte Suche ablegen“');
    await js(`(()=>{ const i=document.querySelector('.web-blatt input'); i.value='Rechnungen 2026'; i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})); return true })()`);
    await bis(`!document.querySelector('.web-blatt')`, 'Blatt geschlossen'); await taste2('Escape'); await bis(`!document.querySelector('.ge-sq')`, 'Esc schließt die schnelle Suche');
    await bis(`[...document.querySelectorAll('.ge-gs')].some((b) => b.textContent.includes('Rechnungen 2026'))`, 'links steht die gesicherte Suche');
    assert.ok(existsSync(join(ablage, '.suchen.json')), 'liegt in der Ablage');
    await taste2('f', { metaKey: true }); await bis(`document.querySelector('.ge-sq')`, '⌘F noch einmal'); await tippen('.ge-sq input', 'Stadtwerke'); await bis(`document.querySelector('.ge-sq-z')`, 'Treffer');
    await taste2('Enter', { metaKey: true }); await bis(`!document.querySelector('.ge-sq') && document.querySelector('.ge-pfad b')?.textContent === 'Rechnungen'`, '⌘↩ öffnet den Ordner des Treffers');

    await js(`document.getElementById('p-zurueck').click()`); await bis(`document.querySelector('.ge-gs')`, 'in der Übersicht stehen die gesicherten Suchen links');
    await js(`[...document.querySelectorAll('.ge-gs')].find((b) => b.textContent.includes('Rechnungen 2026')).click()`);
    await bis(`document.querySelector('.ge-sz')`, 'gesicherte Suche zeigt Treffer'); assert.equal(await js(`document.getElementById('p-suche').value`), 'Rechnungen aus 2026');
    assert.equal(await js(`document.querySelector('.ge-gs.on') !== null`), true, 'die gesicherte Suche ist links gewählt');
    await js(`document.getElementById('s-sichern').click()`); await bis(`document.querySelector('.web-blatt')`, 'Blatt über den Knopf'); await js(`document.querySelector('.web-blatt [data-zu]').click()`);
    assert.deepEqual(fehler, [], 'keine Fehler in der Konsole');
  } finally { try { ws?.close(); } catch { } await chromeBeenden(ch); await serverBeenden(server);
    rmSync(tmp, { recursive: true, force: true }); }
});
