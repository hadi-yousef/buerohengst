import { test, before, after } from 'node:test';
import { N as ANREDE } from '../werkzeuge/nutzer.mjs';
const re = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beispiele, erster, zweiter, mitLager, mitAssets } from './engine-teile.mjs';
import { freierPort } from './freier-port.mjs';
import { chromeBeenden, probenServerStarten } from './server-ende.mjs';
import { chrome } from '../werkzeuge/plattform.mjs';
import { cdpWert } from './cdp-wert.mjs';
import { SCHLUESSEL, fensterSkript } from './fenster-kopf.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), tmp = mkdtempSync(join(tmpdir(), 'notizen-ui-'));
const ORD = join(tmp, 'lernen', 'notizbuecher'), programm = chrome(), ohneChrome = !programm && 'Chrome nicht gefunden (CHROME=<Programm>)';
const ohneLager = ohneChrome || (!mitLager && 'Bereich Lager nicht in engine.json (F-090)'), ohneLagerAssets = ohneChrome || (!(mitLager && mitAssets) && 'Bereich Lager oder Assets nicht in engine.json (F-090)');
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
let beenden, ch, ws, basis, sende, js, bis; const fehler = [];

before(async () => {
  if (!programm) return;
  process.env.ENGINE_NOTIZBUECHER_ORDNER = ORD;
  const N = await import('../werkzeuge/notizbuecher.mjs');
  N.buchNeu('Prüfbuch');
  for (const t of ['## Alpha Messung\nWiderstand 4,7 kΩ gemessen', '## Beta Löten\nLötkolben auf 350 °C', '## Gamma\nnur Text']) N.notizSchreiben('pruefbuch', null, t, { basis: null });
  const INH = join(tmp, 'inhalt'); mkdirSync(INH);
  writeFileSync(join(INH, 'daten.json'), '{"titel":"Lektion 1"}');
  writeFileSync(join(INH, 'lektion.html'), `<!doctype html><body><script>
    fetch('daten.json').then((r) => r.json()).then((d) => { document.body.dataset.titel = d.titel; document.body.dataset.fertig = '1'; });
    fetch(location.search.slice(1) + '/api/app/post/uebliche', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(() => { document.body.dataset.engine = 'erreicht'; }, () => { document.body.dataset.engine = 'gesperrt'; });
  </script></body>`);
  const port = await freierPort(); basis = `http://localhost:${port}`;
  beenden = probenServerStarten(join(wurzel, 'server.mjs'), { cwd: wurzel, schluessel: SCHLUESSEL, env: { ...process.env, PORT: String(port), ENGINE_NOTIZBUECHER_ORDNER: ORD, ENGINE_INHALT_ORDNER: join(tmp, 'inhalt'), ENGINE_LERNEN_ORDNER: join(tmp, 'lernen'),
    ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'), ENGINE_AUFBAU_ORDNER: join(tmp, 'aufbauten'), ENGINE_STAND_ORDNER: join(tmp, 'w'),
    ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_NICHT_OEFFNEN: '1', ENGINE_BEISPIELE_ORDNER: beispiele,
    ERSATZ_PROTOKOLL: join(tmp, 'claude.jsonl'), AGENT_MODEL: '',
    ENGINE_AUSWEIS_ORDNER: join(tmp, 'ausweise') } });
  const profil = join(tmp, 'chrome'); mkdirSync(profil);
  ch = spawn(programm, ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--user-data-dir=${profil}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  let bereit = false; for (let i = 0; i < 80 && !bereit; i++) { try { bereit = (await (await fetch(`${basis}/api/app/notizbuecher`)).json()).buecher.some((b) => b.id === 'pruefbuch'); } catch { await warte(100); } }
  assert.ok(bereit, 'eigener Server antwortet');
  let dport; for (let i = 0; i < 100 && !dport; i++) { await warte(100); try { dport = readFileSync(join(profil, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { } }
  let ziel; for (let i = 0; i < 50 && !ziel; i++) { try { ziel = (await (await fetch(`http://127.0.0.1:${dport}/json`)).json()).find((t) => t.type === 'page'); } catch { await warte(100); } }
  assert.ok(ziel, 'Chrome meldet sich');
  ws = new WebSocket(ziel.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
  let nr = 0; const offen = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && offen.has(m.id)) { offen.get(m.id)(m); offen.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') fehler.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); });
  sende = (method, params = {}) => new Promise((ok) => { const i = ++nr; offen.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
  js = async (code) => cdpWert(await sende('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }), `Seite: ${code.slice(0, 80)}`);
  bis = (bed, was) => js(`(async()=>{ for(let i=0;i<100;i++){ if(${bed}) return true; await new Promise(r=>setTimeout(r,100)); } return false })()`).then((ok) => assert.ok(ok, was));
  await sende('Runtime.enable'); await sende('Page.enable'); huelleSkript = (await sende('Page.addScriptToEvaluateOnNewDocument', { source: fensterSkript(basis) })).result.identifier;
});

let huelleSkript = null;
const claudeZeilen = () => { try { return readFileSync(join(tmp, 'claude.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
async function echterKlick(sel) {
  const p = await js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await sende('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
}
async function vorwaermenMitlesen() {
  const urls = [], hoeren = (e) => { const m = JSON.parse(e.data); if (m.method === 'Network.requestWillBeSent' && /\/vorwaermen$/.test(m.params.request.url)) urls.push(m.params.request.url); };
  ws.addEventListener('message', hoeren); await sende('Network.enable');
  return { urls: () => [...urls], zu: async () => { ws.removeEventListener('message', hoeren); await sende('Network.disable'); } };
}
after(async () => {
  try {
    if (ws?.readyState === WebSocket.OPEN && ch.exitCode === null && !ch.signalCode) {
      const ende = once(ch, 'exit', { signal: AbortSignal.timeout(5000) }).catch((e) => {
        if (e.name !== 'AbortError') throw e;
      });
      ws.send(JSON.stringify({ id: 0, method: 'Browser.close' }));
      await ende;
    }
  } finally {
    ws?.close();
    await chromeBeenden(ch);
    await beenden?.();
    await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('Lager › Notizen in Chrome: rechtes Feld zeigt seinen Zustand, Suche filtert die Notizen, „Neue Notiz“ legt eine Notiz an', { skip: ohneLager, timeout: 90000 }, async () => {
  await sende('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sende('Page.navigate', { url: `${basis}/app/?bereich=lager&tab=notizen,pruefbuch` });
  await bis(`window.engineBereit && document.querySelectorAll('.vl-nz-zeile').length === 3 && document.querySelector('.vl-nz-schreib .nb-text .z')`, 'Notizbuch mit 3 Notizen und offener Notiz');
  const lage = () => js(`(() => { const k = document.getElementById('f-rechts'), r = document.getElementById('rechts');
    return { knopf: !!k && !k.hidden && k.getBoundingClientRect().width > 0, an: !!k?.classList.contains('on'), feld: getComputedStyle(r).display !== 'none' && r.getBoundingClientRect().width > 0 }; })()`);

  assert.deepEqual(await lage(), { knopf: false, an: true, feld: false }, 'Notizen: Feld zu, Knopf nicht sichtbar');
  await js(`document.querySelector('#links .li[data-g="arbeit"]').click()`); await bis(`document.querySelector('#mmitte .kopfzeile-l')`, 'Lager › In Arbeit');
  assert.deepEqual(await lage(), { knopf: true, an: true, feld: true }, 'Lager: Knopf an, Feld offen');
  await js(`document.getElementById('f-rechts').click()`); await warte(150);
  assert.deepEqual(await lage(), { knopf: true, an: false, feld: false }, '1. Klick schließt das Feld');
  await js(`document.getElementById('f-rechts').click()`); await warte(150);
  assert.deepEqual(await lage(), { knopf: true, an: true, feld: true }, '2. Klick öffnet es wieder');
  await js(`document.querySelector('#links .li[data-g="buch:pruefbuch"]').click()`); await bis(`document.querySelectorAll('.vl-nz-zeile').length === 3`, 'zurück im Notizbuch');
  assert.deepEqual(await lage(), { knopf: false, an: true, feld: false }, 'wieder Notizen: Feld zu, Knopf weg');
  await js(`document.getElementById('f-links').click()`); await warte(150);
  assert.equal((await lage()).feld, false, 'Linkes Feld aus: das rechte bleibt zu'); await js(`document.getElementById('f-links').click()`);

  await js(`(() => { window.__abrufe = []; const echt = window.fetch; window.fetch = (...a) => { window.__abrufe.push(String(a[0])); return echt(...a); }; })()`);
  await js(`(async () => { const f = document.getElementById('l-suchfeld'); f.focus(); for (const z of ['w', 'wi', 'wid']) { f.value = z; f.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 20)); } })()`);
  await bis(`document.querySelector('.vl-nz-lzahl')?.textContent.includes('Treffer')`, 'Treffer der Suche');
  assert.deepEqual(await js(`[...document.querySelectorAll('.vl-nz-zeile b')].map(b => b.textContent)`), ['Alpha Messung'], 'nur die Notiz mit „Widerstand“');
  const ab = await js('window.__abrufe');
  assert.equal(ab.filter((u) => u.includes('/api/app/education')).length, 0, 'keine Kurse nachgeladen');
  assert.equal(ab.filter((u) => u.includes('/api/app/notizbuecher/suche')).length, 1, 'drei Tastendrücke, eine Anfrage');
  await js(`(() => { const f = document.getElementById('l-suchfeld'); f.value = 'loten 350'; f.dispatchEvent(new Event('input')); })()`);
  await bis(`[...document.querySelectorAll('.vl-nz-zeile b')].map(b => b.textContent).join() === 'Beta Löten'`, 'zwei Worte, ö = o, auch im Text');
  await js(`(() => { const f = document.getElementById('l-suchfeld'); f.value = 'xyz'; f.dispatchEvent(new Event('input')); })()`);
  await bis(`document.querySelector('.vl-nz-lzahl')?.textContent.includes('Keine Treffer') && !document.querySelector('.vl-nz-zeile')`, 'xyz: keine Zeile');
  await js(`document.getElementById('l-suchfeld').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await bis(`document.querySelectorAll('.vl-nz-zeile').length === 3 && document.getElementById('l-suchfeld').value === ''`, 'Esc: wieder alle 3');

  assert.match(await js(`document.getElementById('l-neu').textContent`), /Neue Notiz/);
  await js(`document.getElementById('l-neu').click()`);
  await bis(`document.querySelector('.vl-nz-zeile.vl-an b')?.textContent === 'Neue Notiz' && document.activeElement?.classList.contains('nb-text')`, 'neue Notiz offen, Schreibmarke darin');
  assert.equal(await js(`!!document.querySelector('.web-blatt')`), false, 'kein Blatt „Neuer Eintrag“');
  await sende('Input.insertText', { text: 'Delta Probe' });
  const neu = () => readdirSync(join(ORD, 'pruefbuch')).filter((f) => f.endsWith('.md')).map((f) => readFileSync(join(ORD, 'pruefbuch', f), 'utf8')).find((t) => t.includes('Delta Probe'));
  for (let i = 0; i < 40 && !neu(); i++) await warte(100);
  assert.match(neu() ?? '', /^---\nangelegt: .+\ngeaendert: .+\n---\nDelta Probe\n$/, 'Datei der neuen Notiz');
  await bis(`document.querySelector('.vl-nz-zeile.vl-an b')?.textContent === 'Delta Probe' && document.querySelector('.vl-nz-stand')?.textContent === 'Gespeichert'`, 'Liste und Stand nachgezogen');
  assert.equal((await (await fetch(`${basis}/api/app/lager`)).json()).eintraege.filter(x => !x.beispiel).length, 0, 'kein eigener Lager-Eintrag');
  assert.equal(await js(`document.querySelector('#links .li.on')?.dataset.g`), 'buch:pruefbuch', 'bleibt im Notizbuch');
  await js(`document.querySelector('#links .li[data-g="lernen"]').click()`);
  await bis(`document.getElementById('l-suchfeld')?.disabled && document.getElementById('l-neu')?.hidden`, 'Kurse: Suche gesperrt und Lager-Neu ausgeblendet');
  assert.equal((await lage()).knopf, false, 'Kurse: kein Knopf für das geschlossene rechte Feld');
  assert.ok((await (await fetch(`${basis}/api/app/education`)).json()).kurse.length > 0, 'Kurse bleiben verfügbar');
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});

test('Bildvorschau ?tab=: Lager und Assets nehmen die Auswahl aus der Adresse nur einmal, nach einem Bereichswechsel bleibt die eigene Wahl', { skip: ohneLagerAssets, timeout: 60000 }, async () => {
  const bereich = async (id, bed) => { await js(`document.querySelector('#pages .pg[data-b="${id}"]').click()`); await bis(bed, `Bereich ${id} offen`); await warte(300); };
  await sende('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  await sende('Page.navigate', { url: `${basis}/app/?bereich=lager&tab=notizen,pruefbuch` });
  await bis(`window.engineBereit && document.querySelector('#links .li.on')?.dataset.g === 'buch:pruefbuch'`, 'Vorschau öffnet das Notizbuch');
  assert.equal(await js('new URL(location.href).searchParams.has("tab")'), false, '?tab= ist aus der Adresse genommen');
  await js(`document.querySelector('#links .li[data-g="arbeit"]').click()`);
  await bis(`document.querySelector('#links .li.on')?.dataset.g === 'arbeit'`, 'Lager › In Arbeit gewählt');
  await bereich('assets', `document.querySelector('#links .li[data-s]')`);
  await bereich('lager', `document.querySelector('#links .li.on')?.dataset.g`);
  assert.equal(await js(`document.querySelector('#links .li.on')?.dataset.g`), 'arbeit', 'nach der Rückkehr bleibt „In Arbeit“, kein Sprung ins Notizbuch der Vorschau');

  await sende('Page.navigate', { url: `${basis}/app/?bereich=assets&tab=einstellungen` });
  await bis(`window.engineBereit && document.querySelector('#links .li.on')?.dataset.s === 'einstellungen'`, 'Vorschau öffnet die Einstellungen der Assets');
  await js(`document.querySelector('#links .li[data-s="alle"]').click()`);
  await bis(`document.querySelector('#links .li.on')?.dataset.s === 'alle'`, 'Assets › Alle gewählt');
  await bereich('lager', `document.querySelector('#links .li[data-g]')`);
  await bereich('assets', `document.querySelector('#links .li.on')?.dataset.s`);
  assert.equal(await js(`document.querySelector('#links .li.on')?.dataset.s`), 'alle', 'nach der Rückkehr bleibt „Alle“, kein Sprung in die Einstellungen der Vorschau');
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});










const WUNSCH = 7;

test('Untere Leiste ab 1410 px: lange Bereichsnamen und die Zahl der Agenten passen in ihre Pille (F-104)', { skip: ohneChrome, timeout: 30000 }, async () => {
  await sende('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await sende('Page.navigate', { url: `${basis}/app/` });
  await bis(`window.engineBereit && document.querySelectorAll('.pg').length > 1`, 'Oberfläche bereit');
  const p = await js(`(() => { const t = document.querySelector('.pg .pg-t'); t.textContent = 'Änderungen und Pakete';
    const z = document.getElementById('pg-agzahl'); if (z) { z.hidden = false; z.textContent = '12'; }
    return [...document.querySelectorAll('.pg')].map((x) => ({ name: x.textContent.trim(), breit: x.clientWidth, inhalt: x.scrollWidth })); })()`);
  for (const x of p) assert.ok(x.inhalt <= x.breit, `„${x.name}“: Inhalt ${x.inhalt} px passt in ${x.breit} px`);
  assert.ok(p.every((x) => x.breit >= 96), 'kurze Pillen bleiben mindestens 96 px breit');
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});

test('Rechtsklick-Menü mit vielen Einträgen bleibt im Fenster und scrollt (F-058)', { skip: ohneChrome, timeout: 30000 }, async () => {
  await sende('Emulation.setDeviceMetricsOverride', { width: 1000, height: 600, deviceScaleFactor: 1, mobile: false });
  await sende('Page.navigate', { url: `${basis}/app/` });
  await bis(`window.engineBereit`, 'Oberfläche bereit');
  const m = await js(`(async () => {
    const { menueAuf, menueZu } = await import('/app/kontextmenue.js');
    menueAuf(300, 40, Array.from({ length: 40 }, (_, i) => ({ text: 'Ordner ' + (i + 1), icon: 'folder', tun() {} })));
    const el = document.querySelector('.km'), r = el.getBoundingClientRect();
    const letzter = el.querySelector('button:last-of-type');
    const o = { oben: Math.round(r.top), unten: Math.round(r.bottom), hoch: Math.round(r.height), fenster: innerHeight, inhalt: el.scrollHeight, scrollt: getComputedStyle(el).overflowY };
    el.scrollTop = el.scrollHeight; o.letzterSichtbar = letzter.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 1;
    menueZu(); o.zu = !document.querySelector('.km'); return o; })()`);
  assert.ok(m.inhalt > m.fenster, `Probe gilt nur, wenn der Inhalt höher ist als das Fenster (${m.inhalt} > ${m.fenster} px)`);
  assert.ok(m.oben >= 0 && m.unten <= m.fenster, `Menü liegt im Fenster (${m.oben} bis ${m.unten} von ${m.fenster} px)`);
  assert.equal(m.scrollt, 'auto', 'Menü scrollt'); assert.ok(m.letzterSichtbar, 'der letzte Eintrag ist durch Scrollen erreichbar'); assert.ok(m.zu, 'Menü geht wieder zu');
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});



test('Browser ohne Hülle: beim Laden keine Frage; ändert der Nutzer etwas, fragt die Seite nach dem Code, Abbrechen lässt das Fenster zum Ansehen, mit Code geht es und bleibt nach Neuladen (F-149)', { skip: ohneChrome, timeout: 60000 }, async (t) => {
  const dialoge = []; let code = null;
  const hoeren = (e) => { const m = JSON.parse(e.data); if (m.method !== 'Page.javascriptDialogOpening') return; dialoge.push(m.params); sende('Page.handleJavaScriptDialog', m.params.type === 'prompt' && code !== null ? { accept: true, promptText: code } : { accept: m.params.type !== 'prompt' }); };
  ws.addEventListener('message', hoeren);
  await sende('Page.removeScriptToEvaluateOnNewDocument', { identifier: huelleSkript });
  const neuLaden = async () => {
    const meldungen = on(ws, 'message', { signal: t.signal });
    await sende('Page.reload');
    for await (const [ereignis] of meldungen) {
      if (JSON.parse(ereignis.data).method === 'Page.loadEventFired') break;
    }
    await bis('window.engineBereit', 'Oberfläche nach dem Neuladen bereit');
  };
  const anfrage = `fetch('/api/app/post/uebliche', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.status)`;
  const auswerten = async (code, userGesture) => cdpWert(await sende('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture }), userGesture ? 'Anfrage nach Klick' : 'Anfrage der Seite');
  const schreiben = () => auswerten(anfrage, true), vonSelbst = () => auswerten(anfrage, false);
  const codeHolen = async () => (await (await fetch(`${basis}/api/app/fenster/code`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Engine-Fenster': SCHLUESSEL }, body: '{}' })).json()).code;
  try {
    await sende('Page.navigate', { url: `${basis}/app/` });
    await bis('window.engineBereit', 'Oberfläche bereit');
    await js('sessionStorage.clear()');
    await neuLaden();
    assert.equal(await js('typeof window.__engineFenster'), 'undefined', 'kein Schlüssel im Fenster-Objekt');
    assert.equal(await vonSelbst(), 403, 'ohne Schlüssel geht Ändern nicht'); assert.equal(dialoge.length, 0, 'beim Laden und bei Anfragen, die die Seite von sich aus schickt, fragt sie nicht');
    assert.equal(await schreiben(), 403); assert.equal(dialoge.length, 1, 'nach einer Handlung des Nutzers fragt die Seite'); assert.equal(dialoge[0].type, 'prompt'); assert.match(dialoge[0].message, /Code eingeben/);
    assert.equal(await schreiben(), 403); assert.equal(dialoge.length, 1, 'nach „Abbrechen“ fragt die Seite bis zum Neuladen nicht noch einmal');
    await neuLaden(); code = 'AAAA-AAAA';
    assert.equal(await schreiben(), 403, 'falscher Code'); assert.deepEqual(dialoge.slice(1).map((d) => d.type), ['prompt', 'alert'], 'die Seite sagt, dass der Code nicht stimmt');
    code = await codeHolen(); assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.equal(await schreiben(), 200, 'mit dem Code aus der App geht es'); assert.equal(dialoge.length, 4);
    assert.equal(await vonSelbst(), 200); assert.equal(dialoge.length, 4, 'danach ohne Frage');
    await neuLaden();
    assert.equal(await js("performance.getEntriesByType('navigation')[0].type"), 'reload', 'Der bestehende Tab wurde neu geladen');
    assert.equal(await vonSelbst(), 200, 'nach Neuladen bleibt der Tab freigeschaltet'); assert.equal(dialoge.length, 4);
    assert.equal(await js(`fetch('/api/app/post/uebliche', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.status)`), 200, 'auch Rechte beim Agenten-Dienst');
  } finally {
    ws.removeEventListener('message', hoeren);
    await js('sessionStorage.clear()').catch(() => {});
    huelleSkript = (await sende('Page.addScriptToEvaluateOnNewDocument', { source: fensterSkript(basis) })).result.identifier;
  }
});





test('Chrome ohne Fenster wird mit der Leiste „Netz ruhig“: --virtual-time-budget endet nach dem Budget, nicht nach 60 s (Vorlage 0.6.1, Fund 2)', { skip: ohneChrome, timeout: 60000 }, async () => {
  const profil = join(tmp, 'chrome-budget'); mkdirSync(profil);
  const t0 = Date.now();
  const k = spawn(programm, ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--no-first-run', '--disable-extensions', `--user-data-dir=${profil}`, '--virtual-time-budget=2500', '--dump-dom', `${basis}/app/?bereich=${erster.id}`], { stdio: ['ignore', 'pipe', 'ignore'] });
  let dom = ''; k.stdout.setEncoding('utf8').on('data', (d) => { dom += d; });
  const ende = await Promise.race([once(k, 'exit').then(() => 'ende'), warte(20000).then(() => 'zeit')]);
  if (ende === 'zeit') k.kill('SIGKILL');
  assert.equal(ende, 'ende', `Chrome endet nicht innerhalb von 20 s (${Math.round((Date.now() - t0) / 1000)} s)`);
  assert.match(dom, /class="pg[ "]/, 'die Seite ist gezeichnet (Bereiche unten)');
});

test('Kopfleiste in der Mac-App rückt hinter die Fensterknöpfe (F-039), der Inspektor der Assets scrollt statt zu schrumpfen (F-016)', { skip: ohneChrome, timeout: 60000 }, async () => {
  await sende('Page.addScriptToEvaluateOnNewDocument', { source: 'window.webkit = { messageHandlers: { engine: { postMessage() {} } } };' });
  await sende('Emulation.setDeviceMetricsOverride', { width: 1440, height: 560, deviceScaleFactor: 1, mobile: false });
  await sende('Page.navigate', { url: `${basis}/app/?bereich=${mitAssets ? 'assets' : erster.id}` });
  await bis(`window.engineBereit && document.documentElement.classList.contains('in-app')${mitAssets ? ` && document.querySelector('.bib-kl')` : ''}`, 'Seite in der nachgestellten App');

  assert.equal(await js(`getComputedStyle(document.getElementById('top')).paddingLeft`), '84px', 'Titel beginnt hinter den Fensterknöpfen');
  await js(`document.documentElement.classList.add('vorschau')`);
  assert.notEqual(await js(`getComputedStyle(document.getElementById('top')).paddingLeft`), '84px', 'Bildvorschau malt ihre Knöpfe selbst');
  await js(`document.documentElement.classList.remove('vorschau')`);

  if (mitAssets) {
    await js(`document.querySelector('.bib-kl').click()`);
    await bis(`document.querySelector('#rechts .ins.bib-ins') && document.querySelector('#rechts .ins.bib-ins').children.length > 3`, 'Einzelheiten eines Assets offen');
    await warte(500);
    const ins = await js(`(() => { const i = document.querySelector('#rechts .ins.bib-ins');
      const gedrueckt = [...i.children].filter((k) => getComputedStyle(k).position !== 'absolute' && k.scrollHeight - k.getBoundingClientRect().height > 1)
        .map((k) => ({ was: k.className || k.tagName, hoch: Math.round(k.getBoundingClientRect().height), inhalt: k.scrollHeight }));
      return { hoehe: i.clientHeight, inhalt: i.scrollHeight, gedrueckt }; })()`);
    assert.ok(ins.inhalt > ins.hoehe, `Probe gilt nur, wenn der Inhalt höher ist als der Inspektor (${ins.inhalt} > ${ins.hoehe} px)`);
    assert.deepEqual(ins.gedrueckt, [], 'kein Bild und keine Zeile zusammengedrückt, der Inspektor scrollt');
  }
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});

