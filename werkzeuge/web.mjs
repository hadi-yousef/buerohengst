import cluster from 'node:cluster';
import { Server as NetServer } from 'node:net';
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { pipeline } from 'node:stream';
import { basename, dirname, extname, join, normalize } from 'node:path';
import { DATEN, WURZEL, STAND_ORDNER, staende } from './stand.mjs';
import { blenderOeffnen, darunter, kinderBeenden, oeffnen, zeigen, dateiManager } from './plattform.mjs';
import { KATEGORIEN, anzeigeOrt, assetPfad, assetWurzel, assetsLesen, lagerLesen, lagerNeu, lagerOrt, lagerWurzeln } from './bestand.mjs';
import { lernenApi } from './lernen.mjs';
import { aufbauDatei, aufbautenListe } from './aufbau.mjs';
import { einstellungenApi } from './einstellungen.mjs';
import { notizbuecherApi } from './notizbuecher.mjs';
import { postApi, postenDatei } from './post.mjs';
import { arbeitet as buerohengstArbeitet, buerohengstApi, buerohengstStarten } from './buerohengst.mjs';
import { tabellenApi } from './tabellen.mjs';
import { quellenApi } from './quellen.mjs';
import { kalenderApi } from './kalender.mjs';
import { nutzerName } from '../public/nutzer.js';
import { ausDemFenster, fensterKoepfe, fensterSchutz, fensterStreng, schluesselGilt } from './fenster.mjs';
import { KOPF, debugZu, gleich } from './fenster-schluessel.mjs';
import { inhaltServer } from './inhalt.mjs';
import { aktionenWeb } from './aktionen-web.mjs';

if (!cluster.isWorker) throw new Error('Start nur mit node server.mjs');

const ENGINE = JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8'));
const MIT_3D_RENDER = (ENGINE.bereiche ?? []).some((b) => b.id === 'render');
const OEFFENTLICH = join(WURZEL, 'public'), AUSGABE = join(DATEN, 'ausgabe'), THREE = join(WURZEL, 'three');
const ARTEN = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.aif': 'audio/aiff', '.aiff': 'audio/aiff', '.pdf': 'application/pdf', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.stl': 'model/stl', '.hdr': 'image/vnd.radiance' };

const WERKZEUGE = aktionenWeb({ wurzel: WURZEL, engine: ENGINE, dienst: process.env.ENGINE_DIENST_ADRESSE, kopf: KOPF, intern: () => FENSTER.intern, port: () => port });

const eigeneSeite = (req) => { const o = req.headers.origin, h = String(req.headers.host ?? ''); return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h) && (!o || o === `http://${h}`) && /json/.test(req.headers['content-type'] ?? 'application/json'); };
const vonHier = (req) => { const o = req.headers.origin, h = String(req.headers.host ?? ''), sfs = req.headers['sec-fetch-site']; return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h) && (!o || o === `http://${h}`) && (!sfs || sfs === 'same-origin' || sfs === 'none'); };
const ausEigenemFenster = (req) => eigeneSeite(req) && ausDemFenster(req);
const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
const koerper = (req) => new Promise((ok, nein) => {
  let t = ''; req.setEncoding('utf8');
  req.on('data', (d) => { t += d; if (t.length > 65536) { nein(new Error('zu groß')); req.destroy(); } });
  req.on('end', () => { try { ok(t ? JSON.parse(t) : {}); } catch { nein(new Error('kein JSON')); } }); req.on('error', nein);
});
function aufMac(res, was, pfad) {
  if (!pfad) return json(res, { fehler: 'nicht gefunden' }, 404);
  try { const r = was === 'oeffnen' ? oeffnen(pfad) : zeigen(pfad); return json(res, { ok: true, art: r.art ?? null, dateiManager }); } catch (e) { return json(res, { fehler: e.message }, 404); }
}

const SANDBOX_ARTEN = new Set(['.html', '.htm', '.xhtml', '.svg', '.xml']);
const GESPERRT = ['einstellungen.json', 'agent/dienst.log', 'check-letzter-fehler.log', ...(Array.isArray(ENGINE.datei?.gesperrt) ? ENGINE.datei.gesperrt : [])].map((g) => String(g).replace(/^\/+|\/+$/g, '')).filter(Boolean);
export function gesperrt(rel) {
  let r; try { r = normalize(decodeURIComponent(rel)).split('\\').join('/').replace(/^\/+/, ''); } catch { return true; }
  if (/^agent\/[^/]+\.(json|jsonl)$/i.test(r)) return true;
  const klein = r.toLowerCase();
  return GESPERRT.some((g) => klein === g.toLowerCase() || klein.startsWith(`${g.toLowerCase()}/`));
}
function datei(res, wurzel, rel, req) {
  let p; try { p = normalize(join(wurzel, decodeURIComponent(rel))); } catch { return json(res, { fehler: 'Pfad nicht lesbar' }, 400); }
  if (!darunter(wurzel, p) || !existsSync(p) || !statSync(p).isFile()) return json(res, { fehler: 'nicht gefunden' }, 404);
  try { if (!darunter(realpathSync(wurzel), realpathSync(p))) return json(res, { fehler: 'nicht gefunden' }, 404); } catch { return json(res, { fehler: 'nicht gefunden' }, 404); }
  const s = statSync(p), art = ARTEN[extname(p).toLowerCase()] ?? 'application/octet-stream';
  const kopf = SANDBOX_ARTEN.has(extname(p).toLowerCase()) && wurzel !== OEFFENTLICH && wurzel !== THREE ? { 'Content-Security-Policy': 'sandbox' } : {};
  const bereich = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  const strom = (opt) => pipeline(createReadStream(p, opt), res, () => {});
  if (bereich && (bereich[1] || bereich[2])) {
    const von = bereich[1] ? +bereich[1] : Math.max(0, s.size - +bereich[2]), bis = bereich[1] && bereich[2] ? Math.min(+bereich[2], s.size - 1) : s.size - 1;
    if (von > bis || von >= s.size) { res.writeHead(416, { 'Content-Range': `bytes */${s.size}` }); return res.end(); }
    res.writeHead(206, { ...kopf, 'Content-Type': art, 'Content-Range': `bytes ${von}-${bis}/${s.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': bis - von + 1 });
    return strom({ start: von, end: bis });
  }
  res.writeHead(200, { ...kopf, 'Content-Type': art, 'Content-Length': s.size, 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' });
  strom();
}

let gemeldet = 0; const MELDEN_MS = Math.min(5000, (Number(process.env.ENGINE_WEB_RUHE_MS) || 3600e3) / 10);
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(String(req.headers.host ?? ''))) return json(res, { fehler: 'nur über localhost' }, 403);
  if (!['GET', 'HEAD'].includes(req.method) && !vonHier(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
  const schreibt = !['GET', 'HEAD'].includes(req.method), ohneSchluessel = schreibt && fensterStreng() && fensterKoepfe(req) && !schluesselGilt(req);
  if (ohneSchluessel) res.setHeader('X-Engine-Fenster', 'fehlt');
  const postEingang = String(req.url).split('?')[0] === '/api/app/post/eingang';
  if (schreibt && !postEingang && !ausDemFenster(req) && !WERKZEUGE.erlaubt(req) && !/^\/api\/app\/(neustart|agent|fenster|aktionen)(\/|$)/.test(String(req.url).split('?')[0])) return json(res, { fehler: ohneSchluessel ? FENSTER_FEHLT : 'nur aus dem Fenster der Engine' }, 403);
  if (Date.now() - gemeldet > MELDEN_MS) { gemeldet = Date.now(); try { process.send?.({ typ: 'anfrage' }); } catch { } }
  let url; try { url = new URL(req.url, 'http://localhost'); } catch { return json(res, { fehler: 'Ungültige Adresse' }, 400); }
  const pfad = url.pathname;
  WERKZEUGE.protokoll(req, res, schreibt);
  if (schliesst && !beendet) { res.writeHead(307, { Location: req.url, Connection: 'close', 'Cache-Control': 'no-store' }); return res.end(); }
  try {
    if (pfad === '/') { res.writeHead(302, { Location: '/app/' }); return res.end(); }
    if (pfad === '/api/engine') return json(res, { name: ENGINE.name, kurz: ENGINE.kurz, bereiche: ENGINE.bereiche, ...(nutzerName(ENGINE.nutzer) ? { nutzer: nutzerName(ENGINE.nutzer) } : {}), ...(process.env.ENGINE_PROBE ? { probe: true } : {}), ...(INHALT ? { inhalt: INHALT } : {}) });
    if (pfad === '/api/app/neustart') return await neustartApi(req, res);
    if (pfad === '/api/app/fenster' || pfad.startsWith('/api/app/fenster/')) return await fensterApi(req, res, pfad.slice('/api/app/fenster'.length));
    if (pfad === '/api/app/drucker' && req.method === 'GET') return json(res, { eingerichtet: false, hinweis: 'Kein Drucker in dieser Engine eingerichtet' });
    if (pfad === '/api/app/werkstatt') return json(res, { staende: staende() });
    if (pfad.startsWith('/datei/werkstatt/')) return datei(res, STAND_ORDNER, pfad.slice('/datei/werkstatt/'.length), req);
    if (pfad === '/api/app/notizbuecher' || pfad.startsWith('/api/app/notizbuecher/')) return await notizbuecherApi(req, res, url, { eigeneSeite, vonHier });
    if (pfad === '/api/app/education' || pfad.startsWith('/api/app/education/')) return await lernenApi(req, res, url, vonHier);
    if (pfad === '/datei/ausgabe/aufbauten/index.json') return json(res, { aufbauten: aufbautenListe() });
    if (pfad.startsWith('/datei/ausgabe/aufbauten/')) { const [id, d, ...mehr] = pfad.slice('/datei/ausgabe/aufbauten/'.length).split('/').map((t) => { try { return decodeURIComponent(t); } catch { return ''; } }); const p = !mehr.length && aufbauDatei(id, d); return p ? datei(res, dirname(p), basename(p), req) : json(res, { fehler: 'nicht gefunden' }, 404); }
    if (pfad === '/api/app/finder' && req.method === 'POST') {
      if (!vonHier(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
      const m = /^ausgabe\/aufbauten\/([^/]+)\/([^/]+)$/.exec(url.searchParams.get('pfad') ?? ''); return aufMac(res, 'finder', m ? aufbauDatei(m[1], m[2]) : null);
    }
    if (pfad.startsWith('/datei/ausgabe/')) { const rel = pfad.slice('/datei/ausgabe/'.length); return gesperrt(rel) ? json(res, { fehler: 'nicht gefunden' }, 404) : datei(res, AUSGABE, rel, req); }
    if (pfad.startsWith('/three/')) return datei(res, THREE, pfad.slice('/three/'.length), req);
    if (pfad === '/api/app/einstellungen') return await einstellungenApi(req, res, { eigeneSeite: (r) => eigeneSeite(r) && ausDemFenster(r), port });
    if (pfad === '/api/app/lager') return json(res, { eintraege: lagerLesen(), zahl: ENGINE.lager?.zahl ?? 'Umfang', ordner: anzeigeOrt(lagerWurzeln()[0].pfad), dateiManager });
    if (pfad === '/api/app/lager/neu' && req.method === 'POST') {
      if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
      try { return json(res, { eintrag: lagerNeu(await koerper(req)) }); } catch (e) { return json(res, { fehler: e.message }, 400); }
    }
    const lz = /^\/api\/app\/lager\/([^/]+)\/(oeffnen|finder)$/.exec(pfad);
    if (lz && req.method === 'POST') {
      if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
      const o = lagerOrt(decodeURIComponent(lz[1])); return aufMac(res, lz[2], o ? o.datei ?? o.ordner : null);
    }
    if (pfad.startsWith('/datei/lager/')) { const [id, ...rest] = pfad.slice('/datei/lager/'.length).split('/'); const o = lagerOrt(decodeURIComponent(id)); return o ? datei(res, o.ordner, rest.join('/'), req) : json(res, { fehler: 'nicht gefunden' }, 404); }
    if (pfad === '/api/app/assets') return json(res, { kategorien: KATEGORIEN.map(({ id, name, symbol }) => ({ id, name, symbol })), assets: assetsLesen(), ordner: anzeigeOrt(assetWurzel('e').pfad), dateiManager });
    const az = /^\/api\/app\/assets\/(oeffnen|finder|blender)$/.exec(pfad);
    if (az && req.method === 'POST') {
      if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
      let o; try { o = await koerper(req); } catch (e) { return json(res, { fehler: e.message }, 400); }
      if (!o.id && az[1] === 'finder') { const w = assetWurzel('e').pfad; mkdirSync(w, { recursive: true }); return aufMac(res, 'oeffnen', w); }
      if (az[1] === 'blender') {
        const a = assetsLesen().find((x) => x.id === o.id && x.art === '3d'), p = a && assetPfad(a.id); if (!p) return json(res, { fehler: 'nicht gefunden' }, 404);
        try { const r = blenderOeffnen(a.eintrag?.blend ? join(dirname(p), a.eintrag.blend) : p); return json(res, { ok: true, probe: !!r.probe, blend: !!a.eintrag?.blend }); } catch (e) { return json(res, { fehler: e.message }, 404); }
      }
      return aufMac(res, az[1], assetPfad(o.id));
    }
    if (pfad.startsWith('/datei/assets/')) { const [k, ...rest] = pfad.slice('/datei/assets/'.length).split('/'); const w = assetWurzel(k); return w ? datei(res, w.pfad, rest.join('/'), req) : json(res, { fehler: 'nicht gefunden' }, 404); }
    if (MIT_3D_RENDER && (pfad === '/api/app/stufen' || pfad.startsWith('/api/app/stufen/'))) { const { stufenApi } = await import('./app-stufen.mjs'); return await stufenApi(req, res, pfad.split('/').slice(4).map((t) => { try { return decodeURIComponent(t); } catch { return ''; } })); }
    if (pfad === '/api/app/post/kalender.ics' || pfad === '/api/app/post/kalender-abonnieren') return await kalenderApi(req, res, url, { vonHier });
    if (pfad === '/api/app/post' || pfad.startsWith('/api/app/post/')) return await postApi(req, res, url, { eigeneSeite: ausEigenemFenster, vonHier });
    if (pfad === '/api/app/buerohengst' || pfad.startsWith('/api/app/buerohengst/')) return await buerohengstApi(req, res, url, { eigeneSeite: ausEigenemFenster });
    if (pfad === '/api/app/tabellen' || pfad.startsWith('/api/app/tabellen/')) return await tabellenApi(req, res, url, { eigeneSeite: ausEigenemFenster });
    if (pfad === '/api/app/quellen' || pfad.startsWith('/api/app/quellen/')) return await quellenApi(req, res, url, { eigeneSeite: ausEigenemFenster });
    if (pfad.startsWith('/datei/post/')) {
      const [o, id, ...mehr] = pfad.slice('/datei/post/'.length).split('/').map((x) => { try { return decodeURIComponent(x); } catch { return ''; } });
      const p = !mehr.length && postenDatei(o, id); return p ? datei(res, dirname(p), encodeURIComponent(basename(p)), req) : json(res, { fehler: 'nicht gefunden' }, 404);
    }
    if (pfad === '/app/favicon.png' && !existsSync(join(OEFFENTLICH, 'favicon.png'))) { res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end(); }
    if (pfad === '/app/uebergang.js' && !existsSync(join(OEFFENTLICH, 'uebergang.js'))) { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end('// kein Übergang\n'); }
    if (pfad === '/app/ke/uebergang-namen.js' && !existsSync(join(OEFFENTLICH, 'ke', 'uebergang-namen.js'))) { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end('// kein Übergang\n'); }
    if (pfad.startsWith('/app/')) return datei(res, OEFFENTLICH, pfad.slice('/app/'.length) || 'index.html', req);
    return json(res, { fehler: 'nicht gefunden' }, 404);
  } catch (e) { console.error(e); if (!res.headersSent) json(res, { fehler: e.message }, 500); else res.end(); }
});


const FENSTER = { art: 'alt', intern: '', schluessel: [] };
const FENSTER_FEHLT = 'Dieses Fenster ist noch nicht freigeschaltet. Den Code eingeben, den das Terminal der Engine zeigt (in der App: Ansicht › Code für den Browser).';
async function fensterHolen() {
  if (!process.env.ENGINE_FENSTER) return fensterSchutz({ streng: false });
  delete process.env.ENGINE_FENSTER;
  try { Object.assign(FENSTER, await waechter({ typ: 'fenster' }, 10000)); } catch (e) { FENSTER.art = 'code'; console.error(`Fenster-Schlüssel: ${e.message} Karten und Rechte gehen nicht, bis der Web-Server neu startet.`); }
  fensterSchutz(FENSTER.art === 'alt' ? { streng: false } : { streng: true, gilt: (s) => FENSTER.schluessel.some((x) => gleich(x, s)) });
}
async function fensterApi(req, res, rest) {
  if (!rest && req.method === 'GET') return json(res, { schutz: FENSTER.art, frei: !fensterStreng() || schluesselGilt(req) });
  if (req.method !== 'POST') return json(res, { fehler: 'unbekannt' }, 404);
  if (!fensterStreng()) return json(res, { fehler: 'Diese Engine prüft noch ohne Schlüssel (alte App). Kein Code nötig.' }, 409);
  if (rest === '/code') {
    if (!schluesselGilt(req)) return json(res, { fehler: 'nur aus dem Fenster der Engine' }, 403);
    try { return json(res, await waechter({ typ: 'fenster-code' }, 10000)); } catch (e) { return json(res, { fehler: e.message }, 503); }
  }
  if (rest === '/koppeln') {
    if (!eigeneSeite(req) || !fensterKoepfe(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
    let o; try { o = await koerper(req); } catch (e) { return json(res, { fehler: e.message }, 400); }
    let r; try { r = await waechter({ typ: 'fenster-koppeln', code: String(o.code ?? '').slice(0, 40) }, 10000); } catch (e) { return json(res, { fehler: e.message }, 503); }
    if (!r?.schluessel) return json(res, { fehler: r?.fehler ?? 'Der Code stimmt nicht.' }, r?.code ?? 403);
    FENSTER.schluessel.push(r.schluessel); res.removeHeader('X-Engine-Fenster');
    return json(res, { schluessel: r.schluessel });
  }
  return json(res, { fehler: 'unbekannt' }, 404);
}

let nr = 0; const WARTEN = new Map();
const waechter = (o, ms = 60000) => new Promise((ok, nein) => {
  const n = ++nr, uhr = setTimeout(() => { WARTEN.delete(n); nein(new Error('Der Wächter antwortet nicht.')); }, ms);
  WARTEN.set(n, (m) => { clearTimeout(uhr); ok(m.ergebnis); });
  try { process.send({ ...o, nr: n }); } catch (e) { clearTimeout(uhr); WARTEN.delete(n); nein(e); }
});
async function neustartApi(req, res) {
  if (req.method === 'GET') { try { return json(res, await waechter({ typ: 'stand' }, 10000)); } catch (e) { return json(res, { fehler: e.message }, 503); } }
  if (req.method !== 'POST') return json(res, { fehler: 'Nur GET oder POST' }, 405);
  if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
  let o; try { o = await koerper(req); } catch (e) { return json(res, { fehler: e.message }, 400); }
  const laeuft = await arbeitImWeb();
  if (laeuft.length && o.trotzdem !== true) return json(res, { fehler: `Im Web-Server läuft noch: ${laeuft.join('; ')}. Das endet mit ihm. Neu starten, wenn es fertig ist, oder mit „trotzdem“.`, laeuft }, 409);
  try { const r = await waechter({ typ: 'neustart', dienst: o.dienst === true }); return json(res, r, r.ok ? 200 : 500); } catch (e) { return json(res, { fehler: e.message }, 503); }
}
async function arbeitImWeb() {
  const buerohengst = buerohengstArbeitet();
  if (!MIT_3D_RENDER) return buerohengst;
  const { liste } = await import('./app-stufen.mjs');
  return [...buerohengst, ...liste().filter((a) => a.zustand === 'laeuft').map((a) => `3D-Render „${a.titel}“`)];
}

let port = Number(process.env.PORT || ENGINE.port || 3100);
server.on('error', (e) => { if (e.code === 'EADDRINUSE' && !process.env.PORT && port < (ENGINE.port || 3100) + 20) { port++; server.listen(port, '127.0.0.1'); } else throw e; });
server.on('listening', () => { if (!process.env.ENGINE_WEB_NEU) console.log(`${ENGINE.name}: http://localhost:${port}/app/`); });
let INHALT = null;
server.once('listening', () => {
  const wurzeln = Object.fromEntries((Array.isArray(ENGINE.inhalt) ? ENGINE.inhalt : []).filter((x) => /^[\w-]+$/.test(x?.id ?? '') && x.ordner).map((x) => [x.id, join(WURZEL, x.ordner)]));
  if (process.env.ENGINE_INHALT_ORDNER) wurzeln.probe = process.env.ENGINE_INHALT_ORDNER;
  if (Object.keys(wurzeln).length) inhaltServer({ wurzeln, eingebettetVon: [`http://localhost:${port}`, `http://127.0.0.1:${port}`] }).then((x) => { INHALT = x.adresse; }, (e) => console.error(`Inhalte: ${e.message}`));
});
server.once('listening', () => buerohengstStarten());
if (Number(process.env.ENGINE_WEB_RUHE_MS) > 0) setInterval(() => {
  server.getConnections((fehler, anzahl) => { if (!fehler && anzahl > 0) try { process.send?.({ typ: 'anfrage' }); } catch { } });
}, Math.max(50, MELDEN_MS)).unref();

let schliesst = false, beendet = false;
function aufhoeren(ende = false) {
  if (schliesst && !ende) return; schliesst = true; beendet ||= ende;
  WERKZEUGE.aufhoeren();
  kinderBeenden();
  if (ende) { server.close(); server.closeAllConnections(); return void setImmediate(() => process.exit(0)); }
  NetServer.prototype.close.call(server, () => process.exit(0));
  setTimeout(() => { server.closeAllConnections(); process.exit(0); }, server.keepAliveTimeout + 1500).unref();
}
process.on('message', (m) => {
  if (m?.typ === 'aufhoeren') return aufhoeren(m.ende === true);
  if (m?.nr && WARTEN.has(m.nr)) { WARTEN.get(m.nr)(m); WARTEN.delete(m.nr); }
});
process.on('SIGTERM', () => aufhoeren(true)); process.on('SIGINT', () => aufhoeren(true));
process.on('exit', () => kinderBeenden());

await debugZu((t) => console.error(t));
await fensterHolen();
server.listen(port, '127.0.0.1');
server.once('listening', () => WERKZEUGE.starten());
