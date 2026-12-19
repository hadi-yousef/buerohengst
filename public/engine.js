import { api, esc, tastenName, toast } from './gemeinsam.js';
import { sym } from './symbole.js';
import { spaltenGriff } from './ke/spalten-ziehen.js';

export let BEREICHE = [];
const ID = (s) => document.getElementById(s);
const imApp = !!window.webkit?.messageHandlers?.engine || !!window.engineHuelleAlt;
if (imApp) document.documentElement.classList.add('in-app');
if (new URLSearchParams(location.search).has('vorschau')) document.documentElement.classList.add('vorschau');

const FELDER = 'engine:felder';
export const felder = { links: true, rechts: true };
try { Object.assign(felder, JSON.parse(localStorage.getItem(FELDER) ?? '{}')); } catch { }
function felderSetzen(o) { Object.assign(felder, o); try { localStorage.setItem(FELDER, JSON.stringify(felder)); } catch { } if (aktiv) { layout(aktiv); kopfBauen(); } }

let engine = null, aktiv = null, aktivId = null, zaehler = 0; const module = new Map();
export const ctx = {
  links: ID('links'), mitte: ID('mmitte'), rechts: ID('rechts'), top: ID('top-links'), topRechts: ID('top-rechts'),
  bereich: (id, o) => zeigeBereich(id, o), toast, pop: popZeigen, engine: () => engine,
};

export { toast };
export const offenerBereich = () => (aktiv ? { id: aktivId, modul: aktiv } : null);

async function modul(b) { if (!module.has(b.id)) module.set(b.id, (await import(`./bereiche/${b.id}.js`)).default); return module.get(b.id); }
export async function zeigeBereich(id, o = {}) {
  const b = BEREICHE.find((x) => x.id === id) ?? BEREICHE[0], mein = ++zaehler;
  let v; try { v = await modul(b); } catch (e) { ID('mmitte').innerHTML = `<div class="fehlerbox"><b>Bereich „${esc(b.name)}“ lädt nicht</b>${esc(e.message)}</div>`; console.error(e); return; }
  if (mein !== zaehler) return;
  if (aktiv?.deaktivieren) { try { aktiv.deaktivieren(); } catch (e) { console.warn(e); } }
  for (const f of ['links', 'rechts', 'mmitte']) { ID(f).replaceChildren(); ID(f).onclick = null; ID(f).className = 'feld'; }
  document.querySelector('.pop')?.remove();
  aktiv = v; aktivId = b.id; document.body.dataset.bereich = b.id; document.body.dataset.bereichName = b.name;
  const u = new URL(location.href); u.searchParams.set('bereich', b.id); history.replaceState(null, '', u);
  try { localStorage.setItem('engine:bereich', b.id); } catch { }
  layout(v); kopfBauen(); seitenBauen();
  await v.aktivieren({ ...ctx, ...o });
}
function layout(v) {
  const l = v.layout ?? { links: true, rechts: true }, m = ID('mitte');
  m.classList.toggle('ohne-links', !(l.links && felder.links));
  m.classList.toggle('ohne-rechts', !(l.rechts && felder.rechts));
  spaltenGriff();
}

function kopfBauen() {
  const v = aktiv; if (!v) return;
  const links = ID('top-links'), rechts = ID('top-rechts'), b = BEREICHE.find((x) => x.id === aktivId), lay = v.layout ?? {};
  links.innerHTML = `<span class="titelz">${esc(v.titel ?? b.name)}</span>`;
  const r = `${lay.links ? `<button class="ico${felder.links ? ' on' : ''}" id="f-links" title="Linkes Feld ein/aus">${sym('panel-left')}</button>` : ''}`
    + `${lay.rechts ? `<button class="ico${felder.rechts ? ' on' : ''}" id="f-rechts" title="Rechtes Feld ein/aus">${sym('panel-right')}</button>` : ''}`;
  rechts.innerHTML = r ? `${r}<span class="trenn"></span>` : '';
  rechts.querySelector('#f-links')?.addEventListener('click', () => felderSetzen({ links: !felder.links }));
  rechts.querySelector('#f-rechts')?.addEventListener('click', () => felderSetzen({ rechts: !felder.rechts }));
  if (v.kopf) v.kopf({ links, rechts });
  if (rechts.lastElementChild?.classList.contains('trenn')) rechts.lastElementChild.remove();
}

function seitenBauen() {
  ID('pages').innerHTML = BEREICHE.map((b) => `<button class="pg${b.id === aktivId ? ' on' : ''}" data-b="${b.id}" title="${esc(b.name)}${b.taste ? ` (${tastenName(b.taste)})` : ''}">${sym(b.symbol)}<span class="pg-t">${esc(b.name)}</span>${b.id === 'post' ? '<span class="pg-zahl" id="pg-postzahl" hidden></span>' : ''}</button>`).join('');
  ID('pages').onclick = (e) => { const k = e.target.closest('.pg'); if (k) zeigeBereich(k.dataset.b); };
  statusBauen();
}

let lage = { server: null, werkstatt: 0, staende: 0, post: null };
const PUNKT = { ok: '', warte: 'w', fehler: 'r', aus: 'g' };
function statusBauen() {
  const L = [
    { id: 'server', name: 'Server', z: lage.server === null ? 'aus' : lage.server ? 'ok' : 'fehler' },
    ...(lage.staende ? [{ id: 'werkstatt', name: 'Werkstatt', z: lage.werkstatt ? 'warte' : 'ok' }] : []),
  ];
  ID('st-l').innerHTML = L.map((l) => `<button data-p="${l.id}" title="${esc(l.name)}"><i class="${PUNKT[l.z]}"></i><span>${esc(l.name)}</span></button>`).join('');
  const pb = lage.post?.braucht ?? 0;
  const text = pb ? `${pb} ${pb === 1 ? 'Posten braucht' : 'Posten brauchen'} dich` : lage.werkstatt ? `${lage.werkstatt} ${lage.werkstatt === 1 ? 'Arbeit läuft' : 'Arbeiten laufen'}` : 'Alles ruhig';
  ID('st-r').innerHTML = `<button data-p="lage">${esc(text)}</button><button class="ico" data-p="lage" title="Einzelheiten">${sym('cpu')}</button>`;
  const zp = ID('pg-postzahl'); if (zp) { zp.hidden = !pb; zp.textContent = pb; }
}
async function statusHolen() {
  try {
    const mitPost = BEREICHE.some((b) => b.id === 'post');
    const [w, p] = await Promise.all([api('/api/app/werkstatt').catch(() => ({ staende: [] })), mitPost ? api('/api/app/post?zahl=1').catch(() => null) : null]);
    lage = { server: true, werkstatt: w.staende.filter((s) => s.laeuft).length, staende: w.staende.length, post: p };
  } catch { lage = { ...lage, server: false }; }
  statusBauen();
}
let popId = null;
export function popZeigen(knopf, titel, zeilen, { rechts = false } = {}) {
  document.querySelector('.pop')?.remove();
  if (popId === titel) { popId = null; return; }
  const p = document.createElement('div'); p.className = 'pop';
  p.innerHTML = `<h3>${esc(titel)}</h3>` + zeilen.map(([a, b, lang]) => `<div class="zl${lang ? ' lang' : ''}"><span>${esc(a)}</span><span>${esc(b)}</span></div>`).join('');
  (rechts ? ID('st-r') : ID('st-l')).append(p); popId = titel;
}
document.addEventListener('click', (e) => {
  if (e.target.closest('.pop [data-einst]')) { document.querySelector('.pop')?.remove(); popId = null; zeigeBereich(BEREICHE.some((x) => x.id === 'assets') ? 'assets' : aktivId, { seite: 'einstellungen' }); return; }
  if (e.target.closest('.pop')) return;
  const b = e.target.closest('#st-l button, #st-r button');
  if (!b) { if (!e.target.closest('.pop')) { document.querySelector('.pop')?.remove(); popId = null; } return; }
  const p = b.dataset.p;
  const zeilen = {
    server: [['Engine', engine?.name ?? ''], ['Stand', lage.server ? 'antwortet' : 'antwortet nicht']],
    werkstatt: [['Arbeiten gerade', String(lage.werkstatt)]],
    lage: [['Post', `${lage.post?.braucht ?? 0} brauchen dich`], ...(lage.staende ? [['Werkstatt', `${lage.werkstatt} Arbeiten laufen`]] : [])],
  }[p] ?? [];
  popZeigen(b, b.title || b.textContent, zeilen, { rechts: p === 'lage' });
  if (p === 'lage' && BEREICHE.some((x) => x.id === 'assets')) document.querySelector('.pop')?.insertAdjacentHTML('beforeend', '<div class="akt"><button class="kn" data-einst>Einstellungen …</button></div>');
});

document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key)) { const b = BEREICHE.find((x) => x.taste === +e.key); if (b) { e.preventDefault(); zeigeBereich(b.id); } } });
document.addEventListener('click', (e) => { if (e.target.matches?.('button')) e.target.blur?.(); }, true);
window.engineBereich = (n) => { const b = BEREICHE.find((x) => x.taste === n) ?? BEREICHE[n - 1]; if (b) zeigeBereich(b.id); };
window.engineZiehen = (x, y) => { const el = document.elementFromPoint(x, y); if (!el || !el.closest('#top')) return false; return !el.closest('button, input, a, label, select, textarea, .chipk, .seg'); };

async function start() {
  try { engine = await api('/api/engine'); } catch (e) { document.body.insertAdjacentHTML('beforeend', `<div class="fehlerbox"><b>Keine Verbindung zur Engine</b>${esc(e.message)}</div>`); return; }
  document.title = engine.name ?? 'Engine';
  if (engine.nutzer) document.documentElement.dataset.nutzer = engine.nutzer;
  BEREICHE = (engine.bereiche ?? []).map((b, i) => ({ ...b, taste: b.taste ?? i + 1 }));
  await statusHolen(); setInterval(() => { if (!document.hidden) statusHolen(); }, 4000);
  const q = new URLSearchParams(location.search);
  let gemerkt = null; try { gemerkt = localStorage.getItem('engine:bereich'); } catch { }
  await zeigeBereich(q.get('bereich') ?? gemerkt ?? BEREICHE[0]?.id);
  window.engineBereit = true;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) statusHolen(); });
start();
