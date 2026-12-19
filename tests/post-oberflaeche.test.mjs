import { mitHuelle, fensterSkript } from './fenster-kopf.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden, chromeBeenden } from './server-ende.mjs';
import { chrome } from '../werkzeuge/plattform.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), tmp = mkdtempSync(join(tmpdir(), 'post-ui-')), programm = chrome();
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

test('Demo: Downloads und „Öffnen“ bleiben im Temp-Ordner (sonst landen Demo-Tabellen im echten Downloads-Ordner)', () => {
  const q = readFileSync(join(wurzel, 'werkzeuge', 'demo.mjs'), 'utf8');
  assert.match(q, /ENGINE_DOWNLOADS_ORDNER:\s*join\(tmp/, 'Downloads in den Temp-Ordner');
  assert.match(q, /ENGINE_NICHT_OEFFNEN:\s*'1'/, 'nichts öffnen');
});

test('Post in Chrome: Pfeiltasten, „Jetzt lesen“ ohne Bürohengst, Kasten, Ordner-Menü bei vielen Ordnern', { skip: !programm && 'Chrome nicht gefunden (CHROME=<Programm>)', timeout: 120000 }, async () => {
  const ablage = join(tmp, 'ablage'); cpSync(join(wurzel, 'tests', 'beispiele', 'post'), ablage, { recursive: true });
  const fa = join(ablage, 'Behörden', '2026-11-11 Finanzamt Bescheid 2025', 'posten.json'), fp = JSON.parse(readFileSync(fa, 'utf8'));
  fp.fristen[0].was = 'Beschwerdefrist Einkommensteuerbescheid 2025'; writeFileSync(fa, JSON.stringify(fp, null, 2));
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

    await zustand({ ansicht: 'alle', darE: 'karten', wahlOrdner: 'Rechnungen' });
    const rechtsName = () => js(`document.querySelector('.ge-ins h3')?.textContent ?? ''`);
    assert.equal(await rechtsName(), 'Rechnungen');
    await taste('ArrowRight'); const zweiter = await rechtsName(); assert.notEqual(zweiter, 'Rechnungen', 'Pfeil rechts wählt den nächsten Ordner');
    await taste('ArrowLeft'); assert.equal(await rechtsName(), 'Rechnungen', 'Pfeil links zurück');
    await taste('ArrowDown'); const unten = await rechtsName(); assert.notEqual(unten, 'Rechnungen', 'Pfeil ab springt eine Reihe');
    assert.notEqual(unten, zweiter, 'eine Reihe weiter, nicht nur ein Ordner');
    await taste('ArrowUp'); assert.equal(await rechtsName(), 'Rechnungen', 'Pfeil auf zurück');
    await zustand({ ansicht: 'ordner', ordner: 'Behörden', darF: 'blaetter' });
    const wahl = () => js(`document.querySelector('.ge-bk.on, .ge-lz.on')?.dataset.id ?? ''`), erste = await wahl(); assert.ok(erste, 'im Ordner ist ein Schriftstück gewählt');
    await taste('ArrowRight'); const naechstes = await wahl(); assert.notEqual(naechstes, erste, 'Pfeil rechts: nächstes Schriftstück');
    assert.equal(await js(`document.querySelector('.ge-ins .t')?.textContent`), await js(`document.querySelector('.ge-bk.on > b')?.textContent`), 'rechts steht das gewählte Schriftstück');
    await taste('ArrowLeft'); assert.equal(await wahl(), erste, 'Pfeil links zurück');
    await taste('ArrowLeft'); assert.equal(await wahl(), erste, 'am Anfang bleibt es stehen');
    await zustand({ ansicht: 'ordner', ordner: 'Behörden', darF: 'liste' });
    const ersteL = await wahl(); await taste('ArrowDown'); assert.notEqual(await wahl(), ersteL, 'Liste: Pfeil ab wählt die nächste Zeile');
    await js(`document.getElementById('p-suche').focus()`); const vor = await wahl(); await taste('ArrowDown'); assert.equal(await wahl(), vor, 'im Suchfeld wählen die Pfeile nichts');

    await zustand({ ansicht: 'ordner', ordner: 'Eingangskorb', darF: 'blaetter' });
    await js(`(() => { window.__abrufe = []; const echt = window.fetch; window.fetch = (...a) => { window.__abrufe.push(String(a[0])); return echt(...a); }; })()`);
    await js(`document.querySelector('[data-tun="lesen"]')?.click()`); await warte(400);
    assert.match(await js(`document.body.innerText`), /liest in dieser Umgebung nicht/, 'Meldung statt „liest 2 Schriftstücke“');
    assert.equal((await js('window.__abrufe')).filter((u) => u.includes('/api/app/buerohengst/lesen')).length, 0, 'keine Leseanfrage');

    assert.equal(await js(`(() => { const e = document.querySelector('.ge-gab > span'); return !!e && e.scrollWidth <= e.clientWidth; })()`), true, 'Zeile unter „Bürohengst aus“ nicht abgeschnitten');

    await zustand({ ansicht: 'ordner', ordner: 'Behörden', darF: 'blaetter', wahl: { ordner: 'Behörden', id: '2026-11-11 Finanzamt Bescheid 2025' } });
    await bis(`[...document.querySelectorAll('#rechts .ge-zl')].some((z) => z.innerText.includes('Beschwerdefrist'))`, 'Frist rechts da');
    const zr = await js(`(() => { const z = [...document.querySelectorAll('#rechts .ge-zl')].find((x) => x.innerText.includes('Beschwerdefrist')), b = z.querySelector('b').getBoundingClientRect(), r = z.getBoundingClientRect(); return { b: b.right, r: r.right, l: b.left, rl: r.left }; })()`);
    assert.ok(zr.b <= zr.r + 1 && zr.l >= zr.rl, `Datum der Frist liegt ganz in der Zeile (${JSON.stringify(zr)})`);
    await zustand({ ansicht: 'alle', darE: 'karten' });
    const kr = await js(`(() => { const e = [...document.querySelectorAll('.ge-oc .blatt em')].find((x) => x.textContent.includes('Beschwerdefrist')); if (!e) return null; const k = e.closest('.blatt').getBoundingClientRect(), r = e.getBoundingClientRect(); return { t: e.textContent, r: r.right, k: k.right }; })()`);
    assert.ok(kr && kr.r <= kr.k + 1, `Wert auf der Ordner-Karte bleibt in der Zeile (${JSON.stringify(kr)})`);
    assert.match(kr.t, /bis \d\d\.\d\d\.$/, 'Datum steht am Ende');

    await zustand({ ansicht: 'ordner', ordner: 'Rechnungen', darF: 'blaetter' });
    await js(`(async () => { for (let i = 1; i <= 40; i++) await fetch('/api/app/post/ordner', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Zusatz ' + String(i).padStart(2, '0') }) }); })()`);
    await zustand({ ansicht: 'ordner', ordner: 'Rechnungen', darF: 'blaetter' });
    await js(`document.querySelector('[data-tun="verschieben"]').click()`); await warte(300);
    const m = await js(`(() => { const e = document.querySelector('.km'); const r = e?.getBoundingClientRect(); return e && { unten: r.bottom, oben: r.top, h: innerHeight, scroll: e.scrollHeight > e.clientHeight, n: e.querySelectorAll('button').length }; })()`);
    assert.ok(m && m.n >= 40, `Menü mit allen Ordnern (${m?.n})`);
    assert.ok(m.unten <= m.h && m.oben >= 0, `Menü liegt im Fenster (oben ${m.oben}, unten ${m.unten}, Fenster ${m.h})`);
    assert.equal(m.scroll, true, 'Menü scrollt');
    assert.deepEqual(fehler, [], 'keine Fehler in der Konsole');
  } finally { try { ws?.close(); } catch { } await chromeBeenden(ch); await serverBeenden(server);
    rmSync(tmp, { recursive: true, force: true }); }
});
