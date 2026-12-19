import './werkzeuge/heimat-waechter.mjs';
import './werkzeuge/umzug.mjs';
import cluster from 'node:cluster';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bremse } from './werkzeuge/bremse.mjs';
import { endeHorchen } from './werkzeuge/plattform.mjs';
import { KOPF, debugSchalter, debugZu, fensterLager, schluesselAus, zeileLesen } from './werkzeuge/fenster-schluessel.mjs';
import { HEIMAT_PORT, heimatSetzen } from './werkzeuge/heimat.mjs';

const SELBST = fileURLToPath(import.meta.url), WURZEL = dirname(SELBST);
const WEB = join(WURZEL, 'werkzeuge', 'web.mjs'),ENGINE_JSON = join(WURZEL, 'engine.json');
const DATEN = process.env.ENGINE_DATEN ? resolve(process.env.ENGINE_DATEN) : WURZEL;
if (DATEN !== WURZEL && !process.env.AUFNAHMEN_ORDNER) process.env.AUFNAHMEN_ORDNER = join(DATEN, 'ausgabe', 'aufnahmen');
heimatSetzen(process.env, { wurzel: WURZEL, daten: DATEN, port: process.env.PORT });
const ELTERN = Number(process.env.ENGINE_ELTERN) || null; delete process.env.ENGINE_ELTERN;
const VORGABE_PORT = (() => { try { return Number(JSON.parse(readFileSync(ENGINE_JSON, 'utf8')).port) || null; } catch { return null; } })();
const PROBE = !ELTERN && !!process.env.PORT && Number(process.env.PORT) !== VORGABE_PORT;
if (PROBE) process.env.ENGINE_PROBE = '1'; else delete process.env.ENGINE_PROBE;
const RUHE_MS = Number(process.env.ENGINE_RUHE_MS) || (PROBE ? Number(process.env.ENGINE_PROBE_RUHE_MS) || 3600e3 : 0);
delete process.env.ENGINE_RUHE_MS;
let zuletztAnfrage = Date.now();
process.stdout.on('error', () => {}); process.stderr.on('error', () => {});

await debugZu((t) => console.error(t));
const LEITUNG = process.env.ENGINE_FENSTER_LEITUNG === '1'; delete process.env.ENGINE_FENSTER_LEITUNG; delete process.env.ENGINE_FENSTER;
const HUELLE = LEITUNG && !process.stdin.isTTY ? schluesselAus(await zeileLesen(process.stdin, 5000)) : '';
if (LEITUNG && !HUELLE) console.error('Fenster-Schlüssel: Die Hülle hat keinen Schlüssel geschickt. Karten und Rechte gehen in diesem Fenster nicht (F-149).');
const FENSTER = fensterLager({ huelle: HUELLE, alt: !LEITUNG && !!ELTERN, terminal: process.stdout });
if (FENSTER.art === 'alt') console.error('Fenster-Schlüssel: Diese App ist älter als der Schutz für Karten und Rechte (F-149). Bitte neu bauen: sh app/bauen.sh --einbauen');

function codeStand(...dateien) {
  const h = createHash('sha256'), gesehen = new Set();
  const gehe = (d) => {
    if (gesehen.has(d)) return; gesehen.add(d);
    let t = ''; try { t = readFileSync(d, 'utf8'); } catch { }
    h.update(`${d}\0${t}\0`);
    if (/\.m?js$/.test(d)) for (const m of t.matchAll(/\b(?:from|import)\s*\(?\s*['"](\.\.?\/[^'"]+)['"]/g)) gehe(resolve(dirname(d), m[1]));
  };
  for (const d of dateien) gehe(d);
  return h.digest('hex').slice(0, 16);
}
const EIGEN = codeStand(SELBST), SEIT = Date.now();

let ende = false;


let port = process.env.PORT ? Number(process.env.PORT) : null, web = null;
const webBremse = bremse({ frei: 3, basis: 1000, max: 60e3 });
cluster.setupPrimary({ exec: WEB, silent: true, execArgv: [...process.execArgv, ...debugSchalter().filter((s) => !process.execArgv.includes(s))] });
function webStarten(neu = false) {
  return new Promise((ok, nein) => {
    const w = cluster.fork({ ENGINE_WEB_RUHE_MS: String(RUHE_MS), ENGINE_FENSTER: FENSTER.art, ...(port ? { PORT: String(port) } : {}), ...(neu ? { ENGINE_WEB_NEU: '1' } : {}) });
    let rest = '';
    w.process.stdout.on('data', (d) => process.stdout.write(d));
    w.process.stderr.on('data', (d) => { process.stderr.write(d); rest = (rest + d).slice(-4000); });
    w.on('message', (m) => nachricht(w, m));
    const uhr = setTimeout(() => { w.kill(); nein(new Error('Der neue Web-Server lauscht nach 20 s noch nicht.')); }, 20000);
    w.once('listening', (a) => { clearTimeout(uhr); port ??= a.port; process.env[HEIMAT_PORT] = String(port); ok(w); });
    w.once('exit', (code) => { clearTimeout(uhr); nein(new Error(`Der neue Web-Server endete beim Start (${code}): ${rest.trim().split('\n').filter(Boolean).slice(-4).join(' ')}`)); });
  });
}
const webNochmal = () => {
  const pause = Math.max(300, webBremse.start());
  if (pause > 1000) console.error(`Neustart-Bremse: ${webBremse.zahl()} Starts des Web-Servers in 10 Minuten, der nächste in ${Math.round(pause / 1000)} s`);
  setTimeout(() => { if (ende || web) return; webStarten(true).then((n) => { web = n; }).catch((e) => { console.error(e.message); webNochmal(); }); }, pause);
};
cluster.on('exit', (w) => {
  if (w !== web || ende) return;
  web = null;
  console.error('Web-Server unerwartet beendet: starte ihn neu');
  webNochmal();
});

let kette = Promise.resolve();
async function neustart() {
  const ergebnis = { ok: true, waechter: { pid: process.pid, geaendert: codeStand(SELBST) !== EIGEN } }, alt = web, t0 = performance.now();
  try {
    const neu = await webStarten(true); web = neu;
    ergebnis.web = { ms: Math.round(performance.now() - t0), pid: neu.process.pid, vorher: alt?.process.pid ?? null };
  } catch (e) { ergebnis.ok = false; ergebnis.web = { fehler: `${e.message} Der alte Web-Server läuft weiter.`, pid: alt?.process.pid ?? null }; }
  return { ergebnis, alt: ergebnis.web.vorher ? alt : null };
}
async function stand() {
  return {
    waechter: { pid: process.pid, seit: SEIT, aktuell: codeStand(SELBST) === EIGEN },
    fenster: { art: FENSTER.art },
    web: { pid: web?.process.pid ?? null, port },
  };
}
function nachricht(w, m) {
  if (m?.typ === 'anfrage') { zuletztAnfrage = Date.now(); return; }
  const antwort = (ergebnis) => { try { w.send({ nr: m.nr, ergebnis }); } catch { } };
  if (m?.typ === 'stand') stand().then(antwort);
  if (m?.typ === 'fenster') antwort({ art: FENSTER.art, intern: FENSTER.intern, schluessel: FENSTER.schluessel() });
  if (m?.typ === 'fenster-code') antwort({ code: FENSTER.neuerCode() });
  if (m?.typ === 'fenster-koppeln') antwort(FENSTER.koppeln(m.code));
  if (m?.typ === 'neustart') {
    kette = kette.then(() => neustart(m)).then(({ ergebnis, alt }) => {
      antwort(ergebnis);
      try { alt?.send({ typ: 'aufhoeren' }); } catch { }
    }).catch((e) => antwort({ ok: false, fehler: e.message }));
  }
}

async function schluss() {
  if (ende) return; ende = true;
  for (const w of Object.values(cluster.workers ?? {})) try { w.send({ typ: 'aufhoeren', ende: true }); } catch { }
  setTimeout(() => { for (const w of Object.values(cluster.workers ?? {})) w.process.kill('SIGKILL'); process.exit(); }, 4500).unref();
}
endeHorchen(() => schluss());
if (ELTERN) {
  const da = () => { try { process.kill(ELTERN, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  const pruefe = () => { if (!ende && (process.ppid !== ELTERN || (process.platform === 'win32' && !da()))) { console.error(`Die App (pid ${ELTERN}) ist weg: Engine endet`); schluss(); } };
  setInterval(pruefe, 2000).unref(); pruefe();
}
if (RUHE_MS > 0) setInterval(() => { if (!ende && Date.now() - zuletztAnfrage > RUHE_MS) { console.error(`Probe-Server auf Port ${process.env.PORT}: ${Math.round(RUHE_MS / 60e3)} min ohne Anfrage, endet`); schluss(); } }, Math.min(30000, Math.max(200, RUHE_MS / 4))).unref();

try { web = await webStarten(); } catch (e) { console.error(e.message); process.exitCode = 1; schluss(); }
