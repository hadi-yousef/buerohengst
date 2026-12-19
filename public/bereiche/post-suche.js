import { api, post, esc } from '../gemeinsam.js';
import { menueAuf } from '../kontextmenue.js';
import { blattAuf } from '../blatt.js';
import { euro, datumKurz, wannText } from '../post-zeit.js';
import { markenIn, staemmeVon, wortMuster } from '../suche-text.js';

const MEHR = { 'folder-search': '<path d="M10.7 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v4.1"/><circle cx="17" cy="17" r="3"/><path d="m21 21-1.9-1.9"/>' };
let K = null, ant = null, anfrage = 0, modus = { roh: false }, gesichert = [], aktivGs = null, blatt = null, fi = 0, ov = null;
const sym = (n, z) => (MEHR[n] ? `<svg class="i" viewBox="0 0 24 24">${MEHR[n]}</svg>` : K.sym(n, z));
const FELD = { titel: 'Titel', absender: 'Absender', absender_zeile: 'Absender', worum: 'Worum', datei: 'Datei', text: 'Text' };
const ARTEN = { rechnung: 'Rechnung', behoerde: 'Behörde', versicherung: 'Versicherung', bank: 'Bank', vertrag: 'Vertrag', termin: 'Termin', arbeit: 'Arbeit', bestellung: 'Bestellung', privat: 'Privat', werbung: 'Werbung', betrug: 'Verdächtig', sonstiges: 'Sonstiges' };
const gleich = (a, b) => !!a && !!b && a.ordner === b.ordner && a.id === b.id;

function adresse(q, { roh = false, filter = null } = {}) {
  const p = new URLSearchParams({ q }); if (roh) p.set('roh', '1');
  for (const [k, v] of Object.entries(filter ?? {})) { if (k === 'worte') continue; if (Array.isArray(v)) { if (v.length) p.set(k, v.join(',')); } else if (v != null && v !== '') p.set(k, v); }
  return `/api/app/post/suche?${p}`;
}
const chipWeg = (f, schluessel) => { const n = { ...f, art: [...f.art], worte: [...f.worte] }; for (const k of schluessel) n[k] = k === 'art' ? [] : null; return n; };
const betragText = (c) => euro(c / 100);
const summeText = (s) => (s.anzahl ? `zusammen ${betragText(s.cent)}` : '');

function blattHtml(p, zeilen, worte) {
  const re = worte?.length ? wortMuster(staemmeVon(worte)) : null, t = String(p.titel ?? '').trim().toLowerCase();
  const hl = (s) => { if (!re) return esc(s); let o = '', i = 0; for (const [a, b] of markenIn(s, re)) { o += `${esc(s.slice(i, a))}<mark class="s">${esc(s.slice(a, b))}</mark>`; i = b; } return o + esc(s.slice(i)); };
  const z = zeilen.filter((x, i) => !(i < 3 && x.t.trim().toLowerCase() === t));
  return `<div class="ge-papier-rahmen"><div class="ge-papier" style="--k:${K.FARBE[p.art] ?? '#8e8e93'}"><div class="kopf"><i></i><div><b>${hl(p.absender ?? 'Ohne Absender')}</b>${p.absender_zeile ? `<small>${hl(p.absender_zeile)}</small>` : ''}</div></div>
    <h4>${hl(p.titel)}</h4>${z.map((x) => `<p>${x.mark ? `<mark class="${x.mark}">${hl(x.t)}</mark>` : hl(x.t)}</p>`).join('')}</div></div>`;
}
async function posten(t) {
  const key = `${t.ordner}/${t.id}`; if (blatt?.key === key) return blatt;
  const p = await api(`/api/app/post/posten?ordner=${encodeURIComponent(t.ordner)}&id=${encodeURIComponent(t.id)}`);
  return (blatt = { key, p });
}
const seiten = (t) => { const s = [...new Set((t?.fundstellen ?? []).map((f) => f.seite).filter((x) => x != null))]; return s.length ? `Seite ${s.length === 1 ? s[0] : `${s.slice(0, -1).join(', ')} und ${s.at(-1)}`}` : ''; };
function fundHtml(f) {
  let o = '', i = 0; for (const [a, b] of f.marken) { if (a < i) continue; o += `${esc(f.ausschnitt.slice(i, a))}<mark class="s">${esc(f.ausschnitt.slice(a, b))}</mark>`; i = b; }
  return `<small>${f.seite != null ? `S. ${f.seite}` : f.zeile ? `Z. ${f.zeile}` : esc(FELD[f.feld])}</small>${o}${esc(f.ausschnitt.slice(i))}`;
}
function meta(t) { return [t.absender, t.datum ? datumKurz(t.datum, ant?.heute ?? ov?.ant?.heute) : wannText(t.eingang, ant?.heute ?? ov?.ant?.heute), t.cent ? betragText(t.cent) : ''].filter(Boolean).join(' · '); }
const wo = (t) => `<span class="wo">${K.ordnerBild(1, 16, K.ordnerVon(t.ordner)?.rot)}${esc(t.ordner)}</span>`;

export async function gesichertLaden() { try { gesichert = (await api('/api/app/post/suchen-gesichert')).suchen; } catch { } K?.c() && K.alles(); }
export function linksHtml() {
  if (!gesichert.length) return '';
  return `<div class="bh">Gesicherte Suchen</div>${gesichert.map((g) => `<button class="li ge-gs${aktivGs === g.id && K.st.suche ? ' on' : ''}" data-gs="${esc(g.id)}" title="${esc(g.q || g.name)}">${sym('folder-search')}<span>${esc(g.name)}</span><span class="n">${g.anzahl}</span></button>`).join('')}`;
}
function gesichertOeffnen(g) {
  aktivGs = g.id; K.st.suche = g.q || g.name; const f = document.getElementById('p-suche'); if (f) f.value = K.st.suche;
  anfragen(g.q, g.satz ? { tippen: false } : { roh: true, filter: g.filter, tippen: false });
}
function sichernBlatt(q, filter, satz, danach) {
  blattAuf({ titel: 'Als gesicherte Suche ablegen', text: 'Sie steht links unter „Gesicherte Suchen“ und zählt bei jedem Öffnen neu. Die Post selbst ändert sich dadurch nicht.', knopf: 'Ablegen',
    felder: [{ id: 'name', name: 'Name', platzhalter: 'Zum Beispiel: Diese Woche fällig', wert: q.slice(0, 60) }],
    tun: async (w) => { const r = await post('/api/app/post/suchen-gesichert', { name: w.name, q, filter, satz }); aktivGs = r.id; K.c()?.toast(r.ueberschrieben ? `„${r.name}“ ist neu gesichert.` : `„${r.name}“ liegt links unter „Gesicherte Suchen“.`); await gesichertLaden(); danach?.(); } });
}
function gesichertMenue(e) {
  const b = e.target.closest('[data-gs]'); if (!b) return; e.preventDefault();
  const g = gesichert.find((x) => x.id === b.dataset.gs); if (!g) return;
  menueAuf(e.clientX, e.clientY, [{ text: 'Öffnen', icon: 'search', tun: () => gesichertOeffnen(g) },
    { text: 'Entfernen', icon: 'trash-2', tun: async () => { try { await post('/api/app/post/suchen-gesichert', { weg: g.id }); if (aktivGs === g.id) aktivGs = null; K.c()?.toast(`„${g.name}“ ist aus den gesicherten Suchen entfernt.`); await gesichertLaden(); } catch (x) { K.c()?.toast(x.message, 4000); } } }]);
}
function linksKlickSuche(e) { const b = e.target.closest('[data-gs]'); if (!b) return; const g = gesichert.find((x) => x.id === b.dataset.gs); if (g) gesichertOeffnen(g); }

export async function anfragen(q, { roh = false, filter = null, tippen = true } = {}) {
  const nr = ++anfrage; if (tippen) aktivGs = null; modus = { roh };
  try {
    const r = await api(adresse(roh ? (filter?.worte ?? []).join(' ') : q, { roh, filter }));
    if (!K?.c() || nr !== anfrage || !K.st.suche) return;
    ant = r; K.setTreffer(r.treffer); K.alles();
  } catch (e) { K?.c()?.toast(e.message, 4000); }
}
const filterAendern = (f) => anfragen(null, { roh: true, filter: f, tippen: false });
function chipsHtml(a, mitX = true) { return a.chips.map((c) => `<span class="ge-sq-chip"><span>${esc(c.name)}</span>${esc(c.wert)}${mitX ? `<button data-chipweg="${esc(c.schluessel.join(','))}" title="Entfernen" aria-label="${esc(c.name)} entfernen">${K.sym('x')}</button>` : ''}</span>`).join(''); }
export function mitte() {
  const c = K.c(), d = K.d(), a = ant;
  const kopf = (hin) => `<div class="ge-pfad"><button class="zurueck" id="p-zurueck" title="Alle Ordner (Esc)">${sym('folder')}Ordner</button>${sym('chevron-right')}<b>Suche „${esc(K.st.suche.trim())}“</b><span>${hin}</span></div>`;
  if (!a) { c.mitte.innerHTML = `${kopf('wird gesucht …')}<div class="ge-rolle"></div>`; c.mitte.querySelector('#p-zurueck').onclick = K.zurUebersicht; return; }
  const T = a.treffer, ordnerNamen = d.ordner.map((o) => o.name);
  if (!T.some((x) => gleich(x, K.st.wahl))) K.st.wahl = T[0] ? { ordner: T[0].ordner, id: T[0].id } : null;
  const imOrdner = K.st.ordner && ordnerNamen.includes(K.st.ordner) ? K.st.ordner : a.filter.ordner;
  const hin = `${T.length === a.anzahl ? `${a.anzahl} ${a.anzahl === 1 ? 'Treffer' : 'Treffer'}` : `${T.length} von ${a.anzahl} Treffern`}${summeText(a.summe) ? ` · ${summeText(a.summe)}` : ''} · nach Passung`;
  const leiste = `<div class="ge-sl"><span>Suchen in</span><div class="seg" id="s-ordner"><b data-ord="" class="${a.filter.ordner ? '' : 'on'}">Alle Ordner</b>${imOrdner ? `<b data-ord="${esc(imOrdner)}" class="${a.filter.ordner ? 'on' : ''}">${esc(imOrdner)}</b>` : ''}</div>
    ${a.chips.filter((x) => x.name !== 'Ordner').length ? `<span class="sp"></span><span class="chips">${chipsHtml({ chips: a.chips.filter((x) => x.name !== 'Ordner') })}</span>` : ''}</div>`;
  const warnung = ['gmail', 'icloud'].filter((id) => d.quellen.some((q) => q.id === id && !q.verbunden));
  const gmail = warnung.length === 2 ? `<div class="ge-sq-gmail">${sym('mail')}<span>Gmail und iCloud-Mail sind nicht verbunden: Mails, die nicht in der Ablage liegen, sucht Bürohengst dort nicht mit.</span><a data-quelle="gmail">Verbinden</a></div>` : '';
  const zeilen = T.map((t) => {
    const f = t.fundstellen[0], mehr = t.fundstellen.length > 1 ? `<em>+${t.fundstellen.length - 1}</em>` : '';
    return `<button class="ge-sz${gleich(K.st.wahl, t) ? ' on' : ''}" data-o="${esc(t.ordner)}" data-id="${esc(t.id)}">${K.mini({ art: t.art })}<div class="t"><b>${esc(t.titel)}</b><span>${esc(meta(t))}</span>${t.verdaechtig ? '<span class="ge-tag r">Verdacht</span>' : ''}</div>${wo(t)}
      <div class="f">${f ? `${fundHtml(f)}${mehr}` : `<small>${esc(t.art_name ?? 'Datei')}</small>${esc(t.passt.join(' · '))}`}</div></button>`;
  }).join('');
  const titelGruppe = a.filter.worte.length ? `Wort kommt vor<span>${a.anzahl} · in Titel, Absender, Text aller Seiten und Dateinamen</span>` : `Gefunden<span>${a.anzahl} · nach deinen Filtern, neueste zuerst</span>`;
  const leerHtml = `<div class="ge-leer">${sym('search')}<b>Nichts gefunden</b><p>${a.chips.length || a.filter.worte.length ? 'Ändere oder entferne einen Filter oben.' : 'Gesucht wird in Titel, Absender, Text aller Seiten und Dateinamen. Ein ganzer Satz geht auch: „Rechnungen von Netzwelt aus 2026“.'}</p></div>`;
  c.mitte.innerHTML = `${kopf(hin)}${leiste}<div class="ge-rolle">${T.length ? `<div class="ge-sg">${titelGruppe}</div><div class="ge-sliste">${zeilen}</div>` : leerHtml}${gmail}
    <div class="ge-sfuss"><span>Gesucht in Titel, Absender, Text aller Seiten (auch Scans) und Dateinamen · Summen rechnet der Code, Verdächtiges zählt nicht · Esc leert die Suche</span><button class="kn" id="s-sichern">${sym('folder-search')}Als gesicherte Suche ablegen</button></div></div>`;
  c.mitte.querySelector('#p-zurueck').onclick = K.zurUebersicht;
  c.mitte.querySelector('#s-sichern').onclick = () => sichernBlatt(K.st.suche.trim(), a.filter, !modus.roh);
  c.mitte.querySelector('.ge-sl')?.addEventListener('click', (e) => {
    const w = e.target.closest('[data-chipweg]'), o = e.target.closest('[data-ord]');
    if (w) return filterAendern(chipWeg(a.filter, w.dataset.chipweg.split(',')));
    if (o) filterAendern({ ...a.filter, art: [...a.filter.art], ordner: o.dataset.ord || null });
  });
  c.mitte.querySelector('[data-quelle]')?.addEventListener('click', (e) => { e.stopPropagation(); K.quelleZeigen(e.target.dataset.quelle); });
}

export function rechts() {
  const c = K.c(), t = ant?.treffer.find((x) => gleich(x, K.st.wahl));
  if (!t) { c.rechts.innerHTML = `<div class="ge-leer">${K.sym('search')}<p>${ant?.treffer.length ? 'Kein Schriftstück gewählt.' : 'Kein Treffer.'}</p></div>`; return; }
  const key = `${t.ordner}/${t.id}`; if (c.rechts.dataset.sp !== key) { fi = 0; c.rechts.dataset.sp = key; }
  const zeichnen = (b) => {
    const p = b.p, s = seiten(t), w = ant.filter.worte;
    c.rechts.innerHTML = `<div class="ge-ins"><div class="ge-sauf">${sym('search')}<span id="s-nr"></span><span class="pf"><button data-fvor="-1" title="Vorherige Fundstelle">${sym('chevron-left')}</button><button data-fvor="1" title="Nächste Fundstelle">${sym('chevron-right')}</button></span></div>
      <div class="ge-sblatt">${blattHtml(p, p.zeilen ?? [], w)}</div><div><h3 class="t">${esc(p.titel)}</h3><div class="mt">${esc([p.absender, `liegt in ${p.ordner}`].filter(Boolean).join(' · '))}</div></div>
      ${p.verdacht ? `<div class="kasten r"><b>Verdacht.</b> ${esc(p.verdacht)}</div>` : ''}
      <div>${s ? `<div class="ge-zl"><span>Wort gefunden</span><b>${esc(s)}</b></div>` : ''}${p.betraege.slice(0, 3).map((x) => `<div class="ge-zl"><span class="ge-lang">${esc(x.was)}</span><b class="ge-ganz">${euro(x.betrag, x.waehrung)}</b></div>`).join('')}
        ${p.fristen.slice(0, 2).map((x) => `<div class="ge-zl"><span class="ge-lang">${esc(x.was)} bis</span><b class="ge-ganz">${datumKurz(x.datum, ant.heute)}</b></div>`).join('')}</div>
      <div class="akt"><button class="kn haupt" data-im>Im Ordner zeigen</button><button class="kn" data-orig>Original öffnen</button></div></div>`;
    const marken = () => [...c.rechts.querySelectorAll('.ge-sblatt mark.s')];
    const zeigen = () => {
      const m = marken(); m.forEach((x, i) => x.classList.toggle('jetzt', i === fi));
      c.rechts.querySelector('#s-nr').innerHTML = m.length ? `Fundstelle <b>${fi + 1} von ${m.length}</b> in diesem Schriftstück` : (w.length ? 'Das Wort steht nicht im Text (Titel, Absender oder Dateiname)' : 'Gefunden über deine Filter');
      c.rechts.querySelectorAll('[data-fvor]').forEach((x) => { x.disabled = m.length < 2; });
      m[fi]?.scrollIntoView({ block: 'center', behavior: 'instant' });
    };
    zeigen();
    c.rechts.onclick = (e) => {
      const v = e.target.closest('[data-fvor]'); if (v) { const n = marken().length; if (n) { fi = (fi + +v.dataset.fvor + n) % n; zeigen(); } return; }
      if (e.target.closest('[data-orig]')) return K.tun('oeffnen', { ordner: t.ordner, id: t.id });
      if (e.target.closest('[data-im]')) { K.st.wahl = { ordner: t.ordner, id: t.id }; return K.ordnerOeffnen(t.ordner, { behalten: true }); }
    };
  };
  if (blatt?.key === key) return zeichnen(blatt);
  c.rechts.innerHTML = `<div class="ge-leer">${K.sym('file-text')}<p>Schriftstück wird geöffnet …</p></div>`;
  posten(t).then((b) => { if (K.c() && K.st.suche && gleich(K.st.wahl, t)) zeichnen(b); }).catch(() => { if (K.c()) c.rechts.innerHTML = `<div class="ge-leer"><p>Das Schriftstück gibt es nicht mehr.</p></div>`; });
}

const MENUE_ARTEN = Object.entries(ARTEN);
async function ovAnfrage(q, opt = {}) {
  if (!ov) return; const nr = ++ov.nr;
  try {
    const r = await api(adresse(opt.roh ? (opt.filter?.worte ?? []).join(' ') : q, opt));
    if (!ov || nr !== ov.nr) return;
    ov.ant = r; ov.roh = !!opt.roh; ov.idx = 0; ov.offen = new Set(); ovZeichnen();
  } catch (e) { K?.c()?.toast(e.message, 4000); }
}
const ovListe = () => {
  const a = ov.ant, aus = [];
  for (const g of a.gruppen) { const l = a.treffer.filter((t) => (t.art ?? null) === g.art), n = ov.offen.has(g.art ?? '') ? l.length : Math.min(4, l.length); aus.push({ g, zeilen: l.slice(0, n), rest: l.length - n, alle: g.anzahl }); }
  return aus;
};
const ovFlach = () => ovListe().flatMap((x) => x.zeilen);
function ovZeichnen() {
  if (!ov) return; const a = ov.ant, L = ovListe(), flach = L.flatMap((x) => x.zeilen); if (ov.idx >= flach.length) ov.idx = Math.max(0, flach.length - 1);
  const chips = a.chips.map((c) => `<span class="ge-sq-chip" data-chip="${esc(c.schluessel.join(','))}" title="Ändern"><span>${esc(c.name)}</span>${esc(c.wert)}<button data-chipweg="${esc(c.schluessel.join(','))}" title="Entfernen" aria-label="${esc(c.name)} entfernen">${K.sym('x')}</button></span>`).join('');
  let n = 0;
  const gruppen = L.map(({ g, zeilen, rest }) => `<div class="ge-sq-gr">${sym('file-text')}${esc(g.name)}<span>${g.anzahl}</span>${g.cent != null ? `<b>zusammen ${betragText(g.cent)}</b>` : ''}</div>
    ${zeilen.map((t) => { const i = n++; return `<button class="ge-sq-z${i === ov.idx ? ' on' : ''}" data-i="${i}"><span class="ge-mini-w">${K.mini({ art: t.art })}</span><b>${esc(t.titel)}</b><em>${t.cent ? betragText(t.cent) : ''}${t.verdaechtig ? '<span class="ge-tag r">Verdacht</span>' : ''}</em><small>${K.ordnerBild(1, 15, K.ordnerVon(t.ordner)?.rot)}${esc(t.ordner)} · ${esc(t.datum ? datumKurz(t.datum, a.heute) : wannText(t.eingang, a.heute))}</small></button>`; }).join('')}
    ${rest > 0 ? `<a class="ge-sq-alle" data-alle="${esc(g.art ?? '')}">Alle ${g.anzahl} anzeigen</a>` : ''}`).join('');
  const leer = !flach.length ? `<div class="ge-leer">${K.sym('search')}<b>${a.chips.length || a.filter.worte.length ? 'Nichts gefunden' : 'Schreib wie zu einer Kollegin'}</b><p>${a.chips.length || a.filter.worte.length ? 'Ändere oder entferne einen Filter.' : '„Rechnungen von Netzwelt aus 2026“, „Verträge über 100 €“, „diese Woche fällig“ oder einfach ein Wort.'}</p></div>` : '';
  const rest = ov.el.querySelector('.ge-sq-feld input').value, sum = a.summe;
  ov.el.querySelector('.ge-sq-chips').innerHTML = `<span class="lbl">${sym('search')}Bürohengst versteht</span>${chips}<span class="ge-sq-chip leer" data-plus>+ Filter</span><span class="rechts">${a.anzahl} ${a.anzahl === 1 ? 'Treffer' : 'Treffer'} · alle Ordner${sum.anzahl ? ` · ${summeText(sum)}` : ''}</span>`;
  ov.el.querySelector('.ge-sq-liste').innerHTML = gruppen + leer;
  ov.el.querySelector('.ge-sq-liste .on')?.scrollIntoView({ block: 'nearest' });
  void rest; ovVorschau(flach[ov.idx]);
}
async function ovVorschau(t) {
  const v = ov?.el.querySelector('.ge-sq-vor'); if (!v) return;
  if (!t) { v.innerHTML = ''; return; }
  try {
    const b = await posten(t); if (!ov || !gleich(ovFlach()[ov.idx], t)) return; const p = b.p, w = ov.ant.filter.worte;
    v.innerHTML = `${blattHtml(p, p.zeilen ?? [], w)}<div><h3>${esc(p.titel)}</h3><div class="mt">${esc([p.absender, `liegt in ${p.ordner}`].filter(Boolean).join(' · '))}</div></div>
      ${t.passt.length ? `<div class="warum">Passt, weil:${t.passt.map((x) => `<span class="ge-tag n">${esc(x)}</span>`).join('')}</div>` : ''}${p.verdacht ? `<div class="kasten r"><b>Verdacht.</b> ${esc(p.verdacht)}</div>` : ''}
      <div>${p.betraege.slice(0, 3).map((x) => `<div class="ge-zl"><span class="ge-lang">${esc(x.was)}</span><b class="ge-ganz">${euro(x.betrag, x.waehrung)}</b></div>`).join('')}</div>`;
    v.querySelector('mark.s')?.scrollIntoView({ block: 'nearest' });
  } catch { v.innerHTML = ''; }
}
export function schnellOeffnen() {
  if (ov) { ov.el.querySelector('input').focus(); return; }
  if (!K?.c() || !K.d()?.eingerichtet) return;
  const schleier = document.createElement('div'), el = document.createElement('div');
  schleier.className = 'ge-sq-schleier'; el.className = 'ge-sq'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Suche in der Post');
  el.innerHTML = `<div class="ge-sq-feld">${sym('search')}<input placeholder="Suchen: ein Wort oder ein ganzer Satz" autocomplete="off" spellcheck="false" aria-label="Suchen"><kbd>⌘F</kbd></div><div class="ge-sq-chips"></div>
    <div class="ge-sq-koerper"><div class="ge-sq-liste"></div><div class="ge-sq-vor"></div></div>
    <div class="ge-sq-fuss"><span><kbd>↩</kbd>Öffnen</span><span><kbd>⌘↩</kbd>Im Ordner zeigen</span><span><kbd>⌘S</kbd>Als gesicherte Suche</span><span><kbd>esc</kbd>Schließen</span><span class="rechts">Zeitraum und Summe rechnet der Code · sucht nur am Mac</span></div>`;
  document.body.append(schleier, el);
  ov = { el, schleier, nr: 0, ant: { chips: [], gruppen: [], treffer: [], filter: { worte: [], art: [] }, summe: { anzahl: 0, cent: 0 }, anzahl: 0 }, idx: 0, offen: new Set(), roh: false, uhr: null };
  const f = el.querySelector('input'); f.focus();
  const zu = () => { if (!ov) return; clearTimeout(ov.uhr); ov.schleier.remove(); ov.el.remove(); document.removeEventListener('keydown', taste, true); ov = null; };
  ov.zu = zu; schleier.onclick = zu;
  f.oninput = () => { clearTimeout(ov.uhr); ov.uhr = setTimeout(() => ovAnfrage(f.value.trim()), 120); };
  const oeffnen = (mitCmd) => {
    const t = ovFlach()[ov.idx]; if (!t) return;
    if (mitCmd) { zu(); K.st.wahl = { ordner: t.ordner, id: t.id }; K.ordnerOeffnen(t.ordner, { behalten: true }); } else K.tun('oeffnen', { ordner: t.ordner, id: t.id });
  };
  function taste(e) {
    if (!ov) return;
    const meta = e.metaKey || e.ctrlKey;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (document.querySelector('.km')) return; return zu(); }
    if (meta && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); f.focus(); f.select(); return; }
    if (document.querySelector('.web-blatt, .km')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); const n = ovFlach().length; if (n) { ov.idx = Math.max(0, Math.min(n - 1, ov.idx + (e.key === 'ArrowDown' ? 1 : -1))); ovZeichnen(); } return; }
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); return oeffnen(meta); }
    if (meta && e.key.toLowerCase() === 's') {
      e.preventDefault(); e.stopPropagation(); const a = ov.ant;
      if (!f.value.trim() && !a.chips.length) return K.c()?.toast('Es gibt nichts zu sichern: die Suche ist leer.', 3000);
      sichernBlatt(f.value.trim(), a.filter, !ov.roh);
    }
  }
  document.addEventListener('keydown', taste, true);
  el.addEventListener('click', (e) => {
    const w = e.target.closest('[data-chipweg]'), ch = e.target.closest('[data-chip]'), z = e.target.closest('.ge-sq-z'), al = e.target.closest('[data-alle]'), pl = e.target.closest('[data-plus]');
    if (w) { e.stopPropagation(); return ovAnfrage(null, { roh: true, filter: chipWeg(ov.ant.filter, w.dataset.chipweg.split(',')) }); }
    if (al) { ov.offen.add(al.dataset.alle); return ovZeichnen(); }
    if (z) { ov.idx = +z.dataset.i; ovZeichnen(); return; }
    if (pl) return chipMenue(e, null);
    if (ch) chipMenue(e, ch.dataset.chip.split(',')[0]);
  });
  el.addEventListener('dblclick', (e) => { if (e.target.closest('.ge-sq-z')) oeffnen(false); });
  ovZeichnen();
}
function chipMenue(e, was) {
  const f = ov.ant.filter, heute = ov.ant.heute, j = +heute.slice(0, 4), setze = (n) => ovAnfrage(null, { roh: true, filter: { ...f, art: [...f.art], ...n } });
  const arten = MENUE_ARTEN.map(([k, n]) => ({ text: `Art: ${n}`, icon: 'file-text', tun: () => setze({ art: [k] }) }));
  const zeit = [{ text: `Zeitraum: ${j}`, icon: 'calendar', tun: () => setze({ von: `${j}-01-01`, bis: `${j}-12-31` }) }, { text: `Zeitraum: ${j - 1}`, icon: 'calendar', tun: () => setze({ von: `${j - 1}-01-01`, bis: `${j - 1}-12-31` }) }];
  const betrag = [10000, 50000, 100000].map((c) => ({ text: `Betrag: über ${betragText(c)}`, icon: 'receipt', tun: () => setze({ betrag_min: c + 1, betrag_max: null }) }));
  const ordner = K.d().ordner.map((o) => ({ text: `Ordner: ${o.name}`, icon: 'folder', tun: () => setze({ ordner: o.name }) }));
  const faellig = [{ text: 'Fällig: mit Fälligkeit', icon: 'clock', tun: () => setze({ faellig_von: '1900-01-01', faellig_bis: '2999-12-31' }) }];
  const wahl = was === 'art' ? arten : was === 'von' ? zeit : was === 'betrag_min' || was === 'betrag_max' ? betrag : was === 'ordner' ? ordner : was === 'faellig_von' ? faellig : was === 'absender' ? [] : [...arten.slice(0, 4), ...zeit, ...betrag.slice(0, 2), ...faellig];
  if (!wahl.length) return K.c()?.toast('Den Absender änderst du oben im Satz.', 3000);
  const r = e.target.closest('.ge-sq-chip').getBoundingClientRect(); menueAuf(r.left, r.bottom + 4, wahl);
}

export function sucheStart(k) {
  K = k; gesichertLaden();
  K.c().links.addEventListener('click', linksKlickSuche); K.c().links.addEventListener('contextmenu', gesichertMenue);
  document.addEventListener('keydown', schnellTaste);
}
export function sucheStop() {
  document.removeEventListener('keydown', schnellTaste); ov?.zu?.();
  if (K?.c()) { K.c().links.removeEventListener('click', linksKlickSuche); K.c().links.removeEventListener('contextmenu', gesichertMenue); }
  ant = null; blatt = null; K = null;
}
function schnellTaste(e) {
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f' && K?.c() && !document.querySelector('.web-blatt') && !ov) { e.preventDefault(); e.stopPropagation(); schnellOeffnen(); }
}
export const sucheLeer = () => { ant = null; aktivGs = null; anfrage++; };
export const sucheAktiv = () => !!ant;
