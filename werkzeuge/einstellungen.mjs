import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { DATEN, WURZEL } from './stand.mjs';
import { blender, git, istMac, istWin, laufen, pdftoppm } from './plattform.mjs';

export const kurz = (p) => (p ? String(p).replace(homedir(), '~') : p);
const relativ = (p) => { const r = relative(WURZEL, p); return r && !r.startsWith('..') && !isAbsolute(r) ? r.split(sep).join('/') : kurz(p); };
const engineJson = () => { try { return JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')); } catch { return {}; } };


let MERK = { zeit: 0, o: null };
async function werkzeuge() {
  if (MERK.o && Date.now() - MERK.zeit < 60e3) return MERK.o;
  const fassung = async (p, args, re) => { const t = p ? await laufen(p, args, { ms: 8000 }) : null; return t ? (re.exec(t)?.[1] ?? null) : null; };
  const b = blender(), g = git(), pp = pdftoppm();
  const o = {
    node: { gefunden: true, pfad: kurz(process.execPath), version: process.version.replace(/^v/, '') },
    git: { gefunden: !!g, pfad: kurz(g), version: await fassung(g, ['--version'], /(\d+\.\d+(?:\.\d+)?)/) },
    blender: { gefunden: !!b, pfad: kurz(b), version: await fassung(b, ['--version'], /Blender (\d+\.\d+(?:\.\d+)?)/) },
    pdftoppm: { gefunden: !!pp, pfad: kurz(pp), version: null },
  };
  MERK = { zeit: Date.now(), o }; return o;
}
async function updates() {
  const g = git(); if (!g) return { git: false, remotes: [], stand: null, zweig: null };
  const [rv, log, zweig] = await Promise.all([laufen(g, ['remote', '-v'], { cwd: WURZEL, ms: 5000 }), laufen(g, ['log', '-1', '--format=%cI'], { cwd: WURZEL, ms: 5000 }), laufen(g, ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: WURZEL, ms: 5000 })]);
  const remotes = [...new Map(String(rv ?? '').split('\n').map((z) => z.split(/\s+/)).filter((t) => t[0] && t[1]).map(([name, adr]) => [name, { name, repo: adr.replace(/\/+$/, '').split(/[/:]/).pop().replace(/\.git$/, '') }])).values()];
  return { git: true, remotes, stand: log?.trim() || null, zweig: zweig?.trim() || null };
}

export async function einstellungenStand({ port = Number(process.env.PORT) || 3100 } = {}) {
  const e = engineJson(), o = e.ordner ?? {}, ort = (p, v) => relativ(isAbsolute(p ?? v) ? p ?? v : join(DATEN, p ?? v));
  return {
    werkzeuge: await werkzeuge(),
    ordner: { lager: process.env.ENGINE_LAGER_ORDNER ? kurz(process.env.ENGINE_LAGER_ORDNER) : ort(o.lager, 'lager'), assets: process.env.ENGINE_ASSETS_ORDNER ? kurz(process.env.ENGINE_ASSETS_ORDNER) : ort(o.assets, 'assets'),
      lernen: process.env.ENGINE_LERNEN_ORDNER ? kurz(process.env.ENGINE_LERNEN_ORDNER) : ort(o.lernen, 'lernen'), ausgabe: 'ausgabe',
      papierkorb: kurz(process.env.ENGINE_PAPIERKORB || (istWin ? 'C:\\Papierkorb' : join(homedir(), 'Papierkorb'))) },
    rechner: { system: istWin ? 'Windows' : istMac ? 'macOS' : 'Linux', port },
    updates: await updates(),
  };
}

const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
export async function einstellungenApi(req, res, { eigeneSeite, port }) {
  try {
    if (req.method === 'GET') return json(res, await einstellungenStand({ port }));
    if (req.method !== 'POST') return json(res, { fehler: 'Nur GET' }, 405);
    if (!eigeneSeite(req)) return json(res, { fehler: 'Nur von dieser Seite erlaubt' }, 403);
    return json(res, { fehler: 'Hier ist nichts schreibbar' }, 400);
  } catch (e) { if (!res.headersSent) json(res, { fehler: e.message }, Number.isInteger(e.code) ? e.code : 500); }
}
