import { api, post, esc, dateiManager } from '../gemeinsam.js';
import { sym } from '../symbole.js';
import { menueAuf } from '../kontextmenue.js';
import { blattAuf } from '../blatt.js';
import { felder } from '../engine.js';
import { lernenZeigen, lernenEnde, kursZahl } from '../ke/lernen.js';
import { aufbautenZeigen, aufbautenEnde, aufbauZahl } from '../ke/aufbauten.js';
import { notizbuecherLaden, notizbuecher, notizbuecherGeladen, ersterBuch, notizenGruppe, neuesNotizbuchKnopf, notizbuchZeigen, notizbuchAufgefrischt, notizbuchEnde,
  notizSuche, neueNotiz, neuesNotizbuch, notizbuchMenue, notizSicht, notizVormerken } from '../notizbuecher.js';

const KEY = 'engine:lager';
const st = { gruppe: 'arbeit', ansicht: 'liste', suche: '', auswahl: null };
try { Object.assign(st, JSON.parse(localStorage.getItem(KEY) ?? '{}'), { suche: '' }); } catch { }
const sichern = () => { try { localStorage.setItem(KEY, JSON.stringify({ gruppe: st.gruppe, ansicht: st.ansicht })); } catch { } };
const GRUPPEN = [['alle', 'Alle'], ['arbeit', 'In Arbeit'], ['ruhend', 'Ruhend'], ['fertig', 'Fertig']];
const HINWEIS = { arbeit: ', zuletzt bearbeitet zuerst', ruhend: ', gerade nicht in Arbeit', fertig: ', zuletzt fertig zuerst', beispiele: ', erfundene Beispiele' };
let c = null, items = [], zahlName = 'Umfang', takt = null, signatur = '';
const istNotizen = () => st.gruppe.startsWith('buch:'), istAufbauten = () => st.gruppe === 'aufbauten', istKurse = () => st.gruppe === 'lernen', eigeneMitte = () => istNotizen() || istAufbauten() || istKurse();
const PTAB =(() => { const u = new URL(location.href), t = u.searchParams.get('tab'); if (t === null) return []; u.searchParams.delete('tab'); history.replaceState(null, '', u); return t.split(/[,:]/).filter(Boolean); })();

function gruppePruefen() {
  const B = notizbuecher(), erst = ersterBuch();
  if (st.gruppe === 'notizen') { st.gruppe = erst ? `buch:${erst}` : 'arbeit'; sichern(); return true; }
  if (istNotizen() && notizbuecherGeladen() && !B.some((b) => `buch:${b.id}` === st.gruppe)) { st.gruppe = erst ? `buch:${erst}` : 'arbeit'; sichern(); return true; }
  return false;
}

const passt = (x) => {
  const g = st.gruppe;
  if (g === 'beispiele' ? !x.beispiel : g.startsWith('art:') ? x.art !== g.slice(4) : g !== 'alle' && x.gruppe !== g) return false;
  const q = st.suche.trim().toLowerCase();
  return !q || `${x.titel} ${x.art ?? ''} ${x.id}`.toLowerCase().includes(q);
};
const ja = (x) => x.schritte.filter((s) => s.ok).length;
const umfang = (x) => (x.zahl == null ? '' : `${x.zahl}${x.einheit ? ` ${x.einheit}` : ''}`);

function seite() {
  const n = (f) => items.filter(f).length, arten = new Map(), b = n((x) => x.beispiel);
  for (const x of items) if (x.art) arten.set(x.art, (arten.get(x.art) ?? 0) + 1);
  if ((st.gruppe === 'beispiele' && !b) || (st.gruppe.startsWith('art:') && !arten.has(st.gruppe.slice(4)))) st.gruppe = 'alle';
  const li = (id, name, zahl) => `<button class="li${st.gruppe === id ? ' on' : ''}" data-g="${esc(id)}">${esc(name)}${zahl !== undefined ? `<span class="n">${zahl}</span>` : ''}</button>`;
  const rolle = c.links.querySelector('.rolle')?.scrollTop ?? 0;
  c.links.innerHTML = `<div class="rolle"><div class="bh">Sammlung</div>${GRUPPEN.map(([id, name]) => li(id, name, id === 'alle' ? items.length : n((x) => x.gruppe === id))).join('')}${b ? li('beispiele', 'Beispiele', b) : ''}
    ${arten.size ? `<div class="bh">Arten</div>${[...arten].sort((p, q) => q[1] - p[1] || p[0].localeCompare(q[0], 'de')).map(([a, z]) => li(`art:${a}`, a, z)).join('')}` : ''}
    <div class="bh">Lernen</div>${li('lernen', 'Alle Kurse', kursZahl())}
    <div class="bh">Notizen</div>${notizenGruppe(st.gruppe)}
    <div class="bh">Aufbauten</div>${li('aufbauten', 'Alle Aufbauten', aufbauZahl())}</div>${neuesNotizbuchKnopf()}`;
  c.links.querySelector('.rolle').scrollTop = rolle;
  c.links.onclick = (e) => {
    if (e.target.closest('#vl-nz-neubuch')) { neuesNotizbuch(waehlen); return; }
    const k = e.target.closest('.li[data-g]'); if (!k || k.dataset.g === st.gruppe) return;
    const vorher = st.gruppe; st.gruppe = k.dataset.g; sichern();
    if (istNotizen() || vorher.startsWith('buch:') !== istNotizen() || istAufbauten() || vorher === 'aufbauten' || istKurse() || vorher === 'lernen') sucheLeeren();
    seite(); mitte();
  };
  c.links.oncontextmenu = (e) => { const k = e.target.closest('.li[data-g^="buch:"]'); if (!k) return; e.preventDefault(); notizbuchMenue(e.clientX, e.clientY, k.dataset.g.slice(5), waehlen); };
}
function sucheLeeren() { st.suche = ''; const f = document.getElementById('l-suchfeld'); if (f) f.value = ''; notizSuche(''); }

function kopfTitel() {
  const g = st.gruppe, z = items.filter(passt).length;
  const name = g.startsWith('art:') ? g.slice(4) : g === 'beispiele' ? 'Beispiele' : GRUPPEN.find(([id]) => id === g)?.[1] ?? 'Alle';
  return `<b>${esc(name)}</b><span>${z} ${z === 1 ? 'Eintrag' : 'Einträge'}${HINWEIS[g] ?? ''}</span>`;
}
const bild = (x) => (x.bild ? `<img alt="" src="${esc(x.bild)}">` : sym('package'));
function standZeile(x) {
  const l = x.schritte;
  if (l.length) return `<div class="st7" title="${ja(x)} von ${l.length}">${l.map((s, i) => `<i class="${i < ja(x) ? 'j' : ''}"></i>`).join('')}</div>`;
  return `<span>${x.gruppe === 'fertig' ? 'Fertig' : x.gruppe === 'ruhend' ? 'Ruht' : '–'}</span>`;
}
const zeile = (x) => `<button class="lf${x.id === st.auswahl ? ' on' : ''}" data-id="${esc(x.id)}"><span class="th">${bild(x)}</span><b title="${esc(x.titel)}">${esc(x.titel)}</b><span>${esc(x.art ?? '')}</span><span>${esc(x.format ?? '')}</span><span class="re">${x.zahl ?? '–'}</span>${standZeile(x)}</button>`;
function karte(x) {
  const l = x.schritte, bar = l.length ? `<div class="bar" title="${ja(x)} von ${l.length} Schritten"><i style="width:${Math.round((ja(x) / l.length) * 100)}%"></i></div>` : '';
  return `<button class="gk${x.id === st.auswahl ? ' on' : ''}" data-id="${esc(x.id)}"><span class="bild">${bild(x)}</span><span class="tx"><b>${esc(x.titel)}</b><span class="u">${esc([x.art, umfang(x)].filter(Boolean).join(' · '))}</span>${bar}</span></button>`;
}

function kopfAnpassen() {
  const n = istNotizen(), a = istAufbauten(), l = istKurse();
  if (n) document.body.dataset.vlNotizen = ''; else delete document.body.dataset.vlNotizen;
  const f = document.getElementById('l-suchfeld');
  if (f) { f.placeholder = n ? 'Notizen durchsuchen' : a ? 'Aufbauten haben keine Suche' : l ? 'Kurse haben keine Suche' : 'Lager durchsuchen'; f.disabled = a || l; }
  const k = document.getElementById('l-neu');
  if (k) { k.hidden = a || l; k.innerHTML = n ? `${sym('square-pen')}Neue Notiz` : `${sym('plus')}Neu`; k.title = n ? 'Neue Notiz im gewählten Notizbuch' : 'Neuer Eintrag im Lager'; }
  const r = document.getElementById('f-rechts'); if (r) r.hidden = n || a || l;
  const t = document.querySelector('#top-rechts > .trenn'); if (t) t.hidden = a || l;
  document.getElementById('mitte').classList.toggle('ohne-rechts', n || a || l || !felder.rechts);
  if (n || a || l) document.getElementById('l-ansicht')?.remove(); else if (!document.getElementById('l-ansicht')) ansichtSchalter();
}

async function eigeneMitteZeigen() {
  c.rechts.replaceChildren(); kopfAnpassen();
  if (istNotizen()) { lernenEnde(); aufbautenEnde(); await notizbuchZeigen(c, st.gruppe.slice(5), { waehlen }); }
  else { await notizbuchEnde(); if (!c) return; if (istKurse()) { aufbautenEnde(); await lernenZeigen(c.mitte); } else { lernenEnde(); await aufbautenZeigen(c.mitte); } }
}
function waehlen(gruppe, { mitte: neu = false } = {}) { if (!c) return; st.gruppe = gruppe; sichern(); gruppePruefen(); if (neu) sucheLeeren(); seite(); if (neu || !istNotizen()) mitte(); }
function mitte() {
  if (eigeneMitte()) return eigeneMitteZeigen();
  notizbuchEnde(); lernenEnde(); aufbautenEnde(); kopfAnpassen();
  const liste = items.filter(passt), alt = c.mitte.querySelector('#l-rolle')?.scrollTop ?? 0;
  c.mitte.innerHTML = `<div class="kopfzeile-l">${kopfTitel()}</div>${st.ansicht === 'liste' && liste.length ? `<div class="tk2"><span></span><span>Titel</span><span>Art</span><span>Format</span><span class="re">${esc(zahlName)}</span><span>Stand</span></div>` : ''}
    <div class="rolle" id="l-rolle">${liste.length ? (st.ansicht === 'raster' ? `<div class="gitter">${liste.map(karte).join('')}</div>` : `<div class="liste-film">${liste.map(zeile).join('')}</div>`)
      : `<div class="leerzustand">${sym('warehouse')}<b>${items.length ? 'Nichts gefunden' : 'Das Lager ist leer'}</b><p>${st.suche ? `Zu „${esc(st.suche)}“ gibt es in dieser Gruppe nichts.` : items.length ? 'In dieser Gruppe liegt noch nichts.' : '„Neu“ legt den ersten Eintrag an.'}</p></div>`}</div>`;
  const rolle = c.mitte.querySelector('#l-rolle'); rolle.scrollTop = alt;
  rolle.onclick = (e) => { const k = e.target.closest('[data-id]'); if (k) waehlen1(k.dataset.id); };
  rolle.ondblclick = (e) => { const k = e.target.closest('[data-id]'); if (k) tun(k.dataset.id, 'oeffnen'); };
  rolle.oncontextmenu = (e) => {
    const k = e.target.closest('[data-id]'); if (!k) return; e.preventDefault(); waehlen1(k.dataset.id);
    menueAuf(e.clientX, e.clientY, [{ text: 'Öffnen', icon: 'external-link', tun: () => tun(k.dataset.id, 'oeffnen') }, { text: `Im ${dateiManager} zeigen`, icon: 'folder', tun: () => tun(k.dataset.id, 'finder') }]);
  };
  if (!st.auswahl || !liste.some((x) => x.id === st.auswahl)) st.auswahl = liste[0]?.id ?? null;
  waehlen1(st.auswahl);
}

function ansichtSchalter() {
  const r = document.getElementById('top-rechts'); if (!r) return; r.querySelector('#l-ansicht')?.remove();
  if (eigeneMitte()) return;
  r.insertAdjacentHTML('afterbegin', `<div class="seg" id="l-ansicht"><b data-a="liste" class="${st.ansicht === 'liste' ? 'on' : ''}">Liste</b><b data-a="raster" class="${st.ansicht === 'raster' ? 'on' : ''}">Raster</b></div>`);
  r.querySelector('#l-ansicht').onclick = (e) => { const b = e.target.closest('b'); if (b) { st.ansicht = b.dataset.a; sichern(); mitte(); } };
}

function waehlen1(id) {
  st.auswahl = id;
  c.mitte.querySelectorAll('[data-id]').forEach((k) => k.classList.toggle('on', k.dataset.id === id));
  const x = items.find((i) => i.id === id), r = c.rechts; if (!x) { r.innerHTML = ''; return; }
  const l = x.schritte;
  r.innerHTML = `<div class="det"><div class="vorschau-gross">${x.bild ? `<img alt="" src="${esc(x.bild)}">` : `<div class="leerzustand">${sym('package')}</div>`}</div><div class="in"><h3>${esc(x.titel)}</h3><div class="mt">${esc([[x.art, x.format].filter(Boolean).join(', '), umfang(x), x.beispiel && 'Beispiel'].filter(Boolean).join(' · '))}</div>
    ${x.beschreibung ? `<div class="kasten">${esc(x.beschreibung)}</div>` : ''}
    <div class="akt"><button class="kn haupt" id="l-oeffnen">Öffnen</button><button class="kn" id="l-finder">Im ${dateiManager} zeigen</button></div></div>
    ${l.length ? `<div class="dh">Stand<span>${ja(x)} von ${l.length}</span></div><div class="stufen">${l.map((s) => `<div class="stufe ${s.ok ? 'ok' : ''}"><i class="m">${s.ok ? sym('check') : ''}</i><span>${esc(s.name)}</span><span class="w">${esc(s.wert)}</span></div>`).join('')}</div>` : ''}</div>`;
  r.querySelector('#l-oeffnen').onclick = () => tun(x.id, 'oeffnen');
  r.querySelector('#l-finder').onclick = () => tun(x.id, 'finder');
}
async function tun(id, was) {
  try { const d = await post(`/api/app/lager/${encodeURIComponent(id)}/${was}`); if (was === 'oeffnen' && d.art === 'ordner') c.toast(`Der Eintrag hat keine Hauptdatei. Der ${dateiManager} zeigt seinen Ordner.`, 4000); }
  catch (e) { c.toast(e.message === 'nicht gefunden' ? 'Den Eintrag gibt es nicht mehr.' : e.message, 4000); laden(); }
}

function neu() {
  if (istNotizen()) { neueNotiz(); return; }
  if (istAufbauten() || istKurse()) return;
  const arten = [...new Set(items.map((x) => x.art).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  blattAuf({
    titel: 'Neuer Eintrag', text: 'Er kommt ins Lager unter „In Arbeit“. Dateien legst du danach in seinen Ordner.', knopf: 'Anlegen',
    felder: [{ id: 'titel', name: 'Titel', platzhalter: 'Zum Beispiel: Lüfter leiser' }, { id: 'art', name: 'Art', platzhalter: arten[0] ? `Zum Beispiel: ${arten[0]}` : 'Zum Beispiel: Messung', vorschlaege: arten },
      { id: 'beschreibung', name: 'Beschreibung', mehrzeilig: true, platzhalter: 'Worum es geht, in ein, zwei Sätzen' }],
    tun: async (w) => {
      if (!w.titel.trim()) throw new Error('Gib dem Eintrag einen Titel.');
      const d = await post('/api/app/lager/neu', w);
      if (!c) return;
      st.gruppe = 'arbeit'; st.suche = ''; st.auswahl = d.eintrag.id; sichern();
      const f = document.getElementById('l-suchfeld'); if (f) f.value = '';
      await laden(true); c.toast(`„${d.eintrag.titel}“ liegt im Lager.`);
    },
  });
}

async function laden(immer = false) {
  let d; const [l, nb] = await Promise.all([api('/api/app/lager').then((x) => { d = x; }, (e) => e), notizbuecherLaden()]);
  if (!c) return;
  if (!d) { if (immer) c.mitte.innerHTML = `<div class="fehlerbox"><b>Lager nicht lesbar</b>${esc(l?.message ?? '')}</div>`; return; }
  const s = JSON.stringify(d.eintraege), lagerNeu = s !== signatur;
  if (!immer && !lagerNeu && !nb) return;
  signatur = s; items = d.eintraege; zahlName = d.zahl ?? 'Umfang';
  const anders = gruppePruefen();
  seite();
  if (immer || anders) await mitte();
  else if (istNotizen()) { if (nb) notizbuchAufgefrischt(); }
  else if (!eigeneMitte() && lagerNeu) mitte();
}

export default {
  id: 'lager', titel: 'Lager', layout: { links: true, rechts: true },
  async aktivieren(k) {
    c = k; signatur = '';
    const [p0, p1, p2] = PTAB.splice(0);
    if (p0 === 'notizen') { await notizbuecherLaden(); const b = p1 ?? ersterBuch(); if (b) { st.gruppe = `buch:${b}`; if (p2) notizVormerken(b, p2); sichern(); } }
    else if (p0 && ['lernen', 'aufbauten', 'alle', ...GRUPPEN.map(([g]) => g)].includes(p0)) { st.gruppe = p0; sichern(); }
    await laden(true);
    if (c && (istAufbauten() || istKurse()) && p1) c.mitte.querySelector(`.lkarte[data-k="${CSS.escape(p1)}"], .ab-karte[data-a="${CSS.escape(p1)}"]`)?.click();
    takt = setInterval(() => { if (!document.hidden) laden(); }, 5000);
  },
  deaktivieren() { clearInterval(takt); takt = null; notizbuchEnde(); lernenEnde(); aufbautenEnde(); delete document.body.dataset.vlNotizen; c = null; },
  async zeigen(id) {
    if (!c) return false;
    await laden(true);
    const x = items.find((i) => i.id === id); if (!x || !c) return false;
    if (eigeneMitte() || !passt(x)) { st.suche = ''; const f = document.getElementById('l-suchfeld'); if (f) f.value = ''; waehlen('alle', { mitte: true }); }
    waehlen1(id); return true;
  },
  kopf({ links, rechts }) {
    const name = links.querySelector('.titelz'); if (name && document.title) name.textContent = document.title;
    rechts.insertAdjacentHTML('beforeend', `<button class="kn haupt" id="l-neu">${sym('plus')}Neu</button>`);
    rechts.querySelector('#l-neu').onclick = neu;
    links.insertAdjacentHTML('beforeend', `<label class="suche">${sym('search')}<input id="l-suchfeld" placeholder="Lager durchsuchen" autocomplete="off" spellcheck="false"></label>`);
    const f = links.querySelector('#l-suchfeld'); f.value = st.suche;
    const suchen = () => { if (!c) return; if (istNotizen()) notizSuche(st.suche); else if (!istAufbauten() && !istKurse()) mitte(); };
    f.oninput = () => { st.suche = f.value; suchen(); };
    f.onkeydown = (e) => { if (e.key === 'Escape') { f.value = ''; st.suche = ''; suchen(); } if (e.key === 'Enter' && st.auswahl && !eigeneMitte()) tun(st.auswahl, 'oeffnen'); e.stopPropagation(); };
    ansichtSchalter();
    if (c) kopfAnpassen();
  },
};
