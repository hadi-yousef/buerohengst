import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, renameSync } from 'node:fs';
import { basename, extname, isAbsolute, join, relative } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { DATEN, WURZEL } from './stand.mjs';
import { darunter } from './plattform.mjs';

const engineJson = () => { try { return JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')); } catch { return {}; } };
const ort = (p) => (isAbsolute(p) ? p : join(DATEN, p));
export const beispielOrdner = () => process.env.ENGINE_BEISPIELE_ORDNER || join(WURZEL, 'beispiele');
export function anzeigeOrt(p) {
  const r = relative(WURZEL, p); if (r && !r.startsWith('..') && !isAbsolute(r)) return `${r}/`;
  const unter = (w) => { const x = relative(w, p); return !!x && !x.startsWith('..') && !isAbsolute(x); };
  return unter(tmpdir()) || unter('/private/var/folders') ? `${basename(p)}/` : unter(homedir()) ? `~/${relative(homedir(), p)}/` : `${p}/`;
}
const name = (n) => typeof n === 'string' && n && n.length <= 120 && !n.startsWith('.') && !/[\\/]/.test(n);
const imOrdner = (ordner, rel) => typeof rel === 'string' && rel !== '' && darunter(ordner, join(ordner, rel));
const pfadUrl = (teile) => teile.map(encodeURIComponent).join('/');

export const GRUPPEN = ['arbeit', 'ruhend', 'fertig'];
export function lagerWurzeln() {
  return [{ pfad: process.env.ENGINE_LAGER_ORDNER || ort(engineJson().ordner?.lager ?? 'lager'), beispiel: false }, { pfad: join(beispielOrdner(), 'lager'), beispiel: true }];
}
const text = (x, n) => (x == null || x === '' ? null : String(x).slice(0, n));
function eintragLesen(ordner, id, beispiel) {
  const p = join(ordner, 'eintrag.json'); let e;
  try { e = JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
  if (!e || typeof e !== 'object') return null;
  const bild = imOrdner(ordner, e.bild) && existsSync(join(ordner, e.bild)) ? e.bild : null;
  return {
    id, titel: text(e.titel, 200) ?? id, art: text(e.art, 40), gruppe: GRUPPEN.includes(e.gruppe) ? e.gruppe : 'arbeit',
    format: text(e.format, 20), zahl: Number.isFinite(e.zahl) ? e.zahl : null, einheit: text(e.einheit, 20), beschreibung: text(e.beschreibung, 2000),
    bild: bild ? `/datei/lager/${encodeURIComponent(id)}/${pfadUrl(bild.split('/'))}` : null, datei: imOrdner(ordner, e.datei) ? e.datei : null,
    schritte: Array.isArray(e.schritte) ? e.schritte.slice(0, 20).map((s) => ({ name: text(s?.name, 60) ?? '', ok: !!s?.ok, wert: text(s?.wert, 40) ?? '' })) : [],
    geaendert: Date.parse(e.geaendert ?? '') || statSync(p).mtimeMs, beispiel,
  };
}
export function lagerLesen() {
  const aus = [], ids = new Set();
  for (const w of lagerWurzeln()) {
    let namen; try { namen = readdirSync(w.pfad, { withFileTypes: true }); } catch { continue; }
    for (const n of namen) {
      if (!n.isDirectory() || !name(n.name) || ids.has(n.name)) continue;
      const e = eintragLesen(join(w.pfad, n.name), n.name, w.beispiel); if (e) { aus.push(e); ids.add(n.name); }
    }
  }
  return aus.sort((a, b) => b.geaendert - a.geaendert || a.titel.localeCompare(b.titel, 'de'));
}
export function lagerOrt(id) {
  if (!name(id)) return null;
  for (const w of lagerWurzeln()) {
    const o = join(w.pfad, id);
    if (existsSync(join(o, 'eintrag.json'))) { const e = eintragLesen(o, id, w.beispiel); return e ? { ordner: o, datei: e.datei && existsSync(join(o, e.datei)) ? join(o, e.datei) : null, beispiel: w.beispiel } : null; }
  }
  return null;
}
const kennung = (t) => t.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '') || 'eintrag';
export function lagerNeu({ titel, art, beschreibung } = {}) {
  const t = String(titel ?? '').trim().slice(0, 200); if (!t) throw new Error('Der Eintrag braucht einen Titel.');
  const w = lagerWurzeln()[0].pfad; mkdirSync(w, { recursive: true });
  const basis = kennung(t); let id = basis;
  for (let i = 2; existsSync(join(w, id)) || lagerOrt(id); i++) id = `${basis}-${i}`;
  mkdirSync(join(w, id));
  const e = { titel: t, ...(String(art ?? '').trim() ? { art: String(art).trim().slice(0, 40) } : {}), gruppe: 'arbeit',
    ...(String(beschreibung ?? '').trim() ? { beschreibung: String(beschreibung).trim().slice(0, 2000) } : {}), schritte: [], geaendert: new Date().toISOString() };
  const p = join(w, id, 'eintrag.json'); writeFileSync(`${p}.neu`, JSON.stringify(e, null, 1) + '\n'); renameSync(`${p}.neu`, p);
  return eintragLesen(join(w, id), id, false);
}

export const KATEGORIEN = [
  { id: 'bilder', name: 'Bilder', symbol: 'image', endungen: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'heic', 'tif', 'tiff'] },
  { id: '3d', name: '3D-Modelle', symbol: 'box', endungen: ['glb', 'gltf', 'stl', 'obj', 'fbx', 'blend', 'usdz', '3mf', 'step', 'stp'] },
  { id: 'klang', name: 'Klang', symbol: 'audio-lines', endungen: ['wav', 'mp3', 'm4a', 'aac', 'aif', 'aiff', 'flac', 'ogg'] },
  { id: 'videos', name: 'Videos', symbol: 'film', endungen: ['mp4', 'mov', 'm4v', 'webm'] },
  { id: 'dokumente', name: 'Dokumente', symbol: 'file-text', endungen: ['pdf', 'md', 'txt', 'json', 'csv', 'html', 'docx', 'xlsx', 'pptx', 'rtf'] },
];
const VORSCHAU = /\.vorschau(-[^/]*)?\.(png|jpe?g|webp|svg)$/i, EINTRAG = /\.asset\.json$/i, HOECHSTENS = 3000;
export const BUEHNE = ['glb', 'gltf', 'stl'];
const txt = (x, n) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, n) : null);
const zahlen3 = (a) => (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? a : null);
function eintrag3d(d, basis, datei) {
  let e = {}; try { e = JSON.parse(readFileSync(join(d, `${basis}.asset.json`), 'utf8')) ?? {}; } catch { }
  const imOrdner = (f) => typeof f === 'string' && name(f) && existsSync(join(d, f)) && statSync(join(d, f)).isFile();
  const fassungen = (Array.isArray(e.fassungen) ? e.fassungen : []).filter((f) => f && /^[\w-]{1,40}$/.test(f.id ?? '') && imOrdner(f.datei) && BUEHNE.includes(extname(f.datei).slice(1).toLowerCase()))
    .slice(0, 8).map((f) => ({ id: f.id, name: txt(f.name, 40) ?? f.id, glb: f.datei }));
  const b = e.buehne ?? {};
  return {
    name: txt(e.name, 120) ?? basis, art: txt(e.art, 40) ?? 'Modell', unter: txt(e.unter, 160), beschreibung: txt(e.beschreibung, 2000),
    masse: (Array.isArray(e.masse) ? e.masse : []).filter((m) => Array.isArray(m) && m.length === 2).slice(0, 20).map(([x, y]) => [String(x).slice(0, 40), String(y).slice(0, 60)]),
    verwendet: (Array.isArray(e.verwendet) ? e.verwendet : []).map((v) => String(v).slice(0, 120)).slice(0, 30),
    marken: (Array.isArray(e.marken) ? e.marken : []).filter((m) => m?.anker && m?.text).slice(0, 30).map((m) => ({ anker: String(m.anker).slice(0, 60), text: String(m.text).slice(0, 60), ...(['links', 'rechts', 'oben'].includes(m.seite) ? { seite: m.seite } : {}) })),
    buehne: { ...(zahlen3(b.ort) && zahlen3(b.ziel) ? { ort: b.ort, ziel: b.ziel } : {}), ...(Number.isFinite(b.brennweite) ? { brennweite: b.brennweite } : {}), ...(Number.isFinite(b.drehung) ? { drehung: b.drehung } : {}), ...(Number.isFinite(b.stehhoehe) ? { stehhoehe: b.stehhoehe } : {}) },
    fassungen: [{ id: 'haupt', name: fassungen.length ? 'Standard' : 'Modell', glb: datei }, ...fassungen.filter((f) => f.glb !== datei)],
    blend: imOrdner(e.blend) && /\.blend$/i.test(e.blend) ? e.blend : null, farbe: /^#[0-9a-f]{6}$/i.test(e.farbe ?? '') ? e.farbe : null, eintrag: existsSync(join(d, `${basis}.asset.json`)),
  };
}
export function assetWurzeln() {
  return [{ kurz: 'e', pfad: process.env.ENGINE_ASSETS_ORDNER || ort(engineJson().ordner?.assets ?? 'assets'), beispiel: false }, { kurz: 'b', pfad: join(beispielOrdner(), 'assets'), beispiel: true }];
}
export function assetsLesen() {
  const aus = [];
  for (const w of assetWurzeln()) {
    const gehe = (d, rel, tiefe) => {
      let namen; try { namen = readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const n of namen) {
        if (aus.length >= HOECHSTENS || n.name.startsWith('.')) continue;
        const p = join(d, n.name), r = rel ? `${rel}/${n.name}` : n.name;
        if (n.isDirectory()) { if (tiefe < 4) gehe(p, r, tiefe + 1); continue; }
        if (!n.isFile() || VORSCHAU.test(n.name) || EINTRAG.test(n.name)) continue;
        const endung = extname(n.name).slice(1).toLowerCase(), k = KATEGORIEN.find((x) => x.endungen.includes(endung)); if (!k) continue;
        const basis = n.name.slice(0, -(endung.length + 1)), s = statSync(p), id = `${w.kurz}/${r}`, url = `/datei/assets/${pfadUrl(id.split('/'))}`;
        const v = k.id === 'bilder' ? null : ['png', 'jpg', 'webp', 'svg'].map((e) => `${basis}.vorschau.${e}`).find((f) => existsSync(join(d, f)));
        const a = { id, name: basis, datei: n.name, endung, art: k.id, groesse: s.size, geaendert: s.mtimeMs, ordner: rel, url,
          vorschau: k.id === 'bilder' ? url : v ? `/datei/assets/${pfadUrl([w.kurz, ...(rel ? rel.split('/') : []), v])}` : null, beispiel: w.beispiel };
        if (k.id === '3d') {
          const e = eintrag3d(d, basis, n.name), wurzelUrl = `/datei/assets/${pfadUrl([w.kurz, ...(rel ? rel.split('/') : [])])}/`;
          const bilder = namen.filter((x) => x.isFile() && x.name.startsWith(`${basis}.vorschau`) && VORSCHAU.test(x.name)).map((x) => ({ x, t: /\.vorschau-([^/]*)\.\w+$/i.exec(x.name)?.[1] ?? 'Katalogbild' }))
            .sort((p, q) => (p.t === 'Katalogbild' ? -1 : q.t === 'Katalogbild' ? 1 : p.t.localeCompare(q.t, 'de')))
            .map(({ x, t }) => ({ titel: t, src: `${wurzelUrl}${encodeURIComponent(x.name)}`, groesse: statSync(join(d, x.name)).size }));
          Object.assign(a, { name: e.name, eintrag: e, bilder, wurzel: wurzelUrl, buehne: BUEHNE.includes(endung), dateien: [n.name, ...e.fassungen.slice(1).map((f) => f.glb), ...(e.blend ? [e.blend] : [])].map((f) => ({ name: f, groesse: statSync(join(d, f)).size })) });
        }
        aus.push(a);
      }
    };
    gehe(w.pfad, '', 0);
  }
  return aus.sort((a, b) => a.name.localeCompare(b.name, 'de') || a.id.localeCompare(b.id));
}
export function assetWurzel(kurz) { return assetWurzeln().find((w) => w.kurz === kurz) ?? null; }
export function assetPfad(id) {
  const m = /^([eb])\/(.+)$/.exec(String(id ?? '')); if (!m) return null;
  const w = assetWurzel(m[1]), p = w && join(w.pfad, m[2]);
  return w && darunter(w.pfad, p) && existsSync(p) && statSync(p).isFile() ? p : null;
}
