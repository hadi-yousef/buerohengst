import { api, post, esc, dateiManager } from '../gemeinsam.js';
import { sym as symApp } from '../symbole.js';
import { menueAuf } from '../kontextmenue.js';
import { blattAuf } from '../blatt.js';
import { bisText, datumKurz, dringlich, euro, ibanSchoen, tageZwischen, tagKurz, wannText } from '../post-zeit.js';
import { anfragen as sucheAnfragen, linksHtml as sucheLinks, mitte as sucheMitte, rechts as sucheRechts, sucheLeer, sucheStart, sucheStop } from './post-suche.js';
import { aktenBereich } from './post-akten.js';

const MEHR = { mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  table: '<path d="M12 3v18"/><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>' };
const sym = (n, z) => (MEHR[n] ? `<svg class="i" viewBox="0 0 24 24">${MEHR[n]}</svg>` : symApp(n, z));
const KORB = 'Eingangskorb', SICHTBAR = 9;
const FARBE = { rechnung: '#5b7fa6', behoerde: '#6e6e73', versicherung: '#4f8f9f', bank: '#5f8a6b', vertrag: '#6b68b0', termin: '#a0805a', arbeit: '#8a6f55',
  bestellung: '#5a8fb0', privat: '#9a6aa8', werbung: '#a1a1a6', betrug: '#c4473d', sonstiges: '#8e8e93' };
const QUELLE = { brief: 'Brief', scan: 'Scan', mail: 'Mail', hand: 'Text', datei: 'Datei' }, KONTO = { gmail: 'Gmail', icloud: 'iCloud-Mail' };
const BETRAGART = { bezahlt: 'Bezahlt', gutschrift: 'Gutschrift', abbuchung: 'Abbuchung', laufend: 'Laufender Preis' };
const RHYTHMUS = { monatlich: '/Mon.', vierteljaehrlich: '/Quartal', halbjaehrlich: '/Halbjahr', jaehrlich: '/Jahr' };
const STAND = { neu: 'neu', gelesen: 'gelesen', vorgemerkt: 'vorgemerkt', 'im-kalender': 'im Kalender', erledigt: 'erledigt', abgelegt: 'abgelegt' };
const ANNEHMEN = '.pdf,.jpg,.jpeg,.png,.heic,.heif,.webp,.tif,.tiff,.gif,.bmp,.eml,.txt,.md,.csv,.docx,.doc,.rtf,.odt,.html,.htm';

const KEY = 'engine:post';
const st = { ansicht: 'alle', ordner: null, darE: 'karten', darF: 'blaetter', wahlOrdner: null, wahl: null, alle: false, suche: '', tabelle: 'rechnungen', tFilter: { rechnungen: 'offen', fristen: 'kommend' }, tSort: {} };
try { Object.assign(st, JSON.parse(localStorage.getItem(KEY) ?? '{}'), { suche: '', alle: false }); } catch { }
const sichern = () => { try { localStorage.setItem(KEY, JSON.stringify({ akte: st.akte, akteFilter: st.akteFilter, ansicht: st.ansicht, ordner: st.ordner, darE: st.darE, darF: st.darF, wahlOrdner: st.wahlOrdner, wahl: st.wahl, tabelle: st.tabelle, tFilter: st.tFilter, tSort: st.tSort })); } catch { } };
let c = null, d = null, sig = '', takt = null, treffer = null, einzeln = null, suchUhr = null, tab = null, tz = null, gz = null, gesehenUhr = null;
const SK = { c: () => c, d: () => d, st, FARBE, sym: (n, z) => sym(n, z), ordnerBild: (...a) => ordnerBild(...a), mini: (p) => mini(p), ordnerVon: (n) => ordnerVon(n), setTreffer: (t) => { treffer = t; }, alles: () => alles(),
  tun: (w, x) => tun(w, x), zurUebersicht: () => zurUebersicht(), ordnerOeffnen: (o, x) => ordnerOeffnen(o, x), quelleZeigen: (id) => quelleZeigen(id) };
const A = aktenBereich({ st, get c() { return c; }, get d() { return d; }, sym: (n, z) => sym(n, z), ordnerBild: (...a) => ordnerBild(...a), mini: (p) => mini(p), laden: (x) => laden(x), sichern: () => sichern(), alles: () => alles(),
  zurUebersicht: () => zurUebersicht(), ordnerOeffnen: (o, x) => ordnerOeffnen(o, x), postenVon: (o, id) => postenVon(o, id), entwurfZeigen: (p) => entwurfZeigen(p), sucheLeeren: () => sucheLeeren() });

const ordnerVon = (n) => d?.ordner.find((o) => o.id === n);
const postenVon = (o, id) => d?.posten.find((p) => p.ordner === o && p.id === id);
const ruhig = (p) => p.stand === 'erledigt' || p.stand === 'abgelegt';
const kurz = (t, n) => { const s = String(t ?? '').trim(); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };
const neuesteZuerst = (a, b) => b.eingang.localeCompare(a.eingang);
const gleich = (w, p) => !!w && !!p && w.ordner === p.ordner && w.id === p.id;
const uhrzeit = (iso) => (/T\d{2}:\d{2}/.test(iso ?? '') && !iso.endsWith('T00:00') ? iso.slice(11, 16) : '');
const istUebersicht = () => st.ansicht === 'alle' && !st.suche;
const imOrdner = () => st.ansicht === 'ordner' && !st.suche;
const inTabelle = () => st.ansicht === 'tabelle' && !st.suche;
const zahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;

function ordnerBild(blaetter = 2, breite = 96, rot = false) {
  const p = [[20, 17, -2.5], [27, 15, 1.5], [34, 18, 4]].slice(0, Math.max(0, Math.min(3, blaetter)))
    .map(([x, y, r]) => `<rect class="p" x="${x}" y="${y}" width="50" height="40" rx="1.5" transform="rotate(${r} ${x + 25} ${y + 20})"/>`).join('');
  return `<svg class="ge-ordner${rot ? ' rot' : ''}" viewBox="0 0 100 80" width="${breite}" height="${Math.round(breite * 0.8)}" aria-hidden="true"><path class="b" d="M6 14q0-6 6-6h22.5q3.6 0 5.6 3l3 4.5h44.9q6 0 6 6V70q0 6-6 6H12q-6 0-6-6z"/>${p}<path class="f" d="M6 31q0-5.5 5.5-5.5h77q5.5 0 5.5 5.5v39q0 6-6 6H12q-6 0-6-6z"/><path class="l" d="M11.5 26.1h77"/></svg>`;
}
const mini = (p) => `<svg viewBox="0 0 62 80" class="ge-mini" aria-hidden="true"><rect width="62" height="80" rx="2.5" fill="#fff"/><rect x="9" y="8" width="11" height="11" rx="2" fill="${FARBE[p.art] ?? '#8e8e93'}"/><rect x="23" y="10" width="22" height="2.6" rx="1.3" fill="#9a9aa0"/><rect x="23" y="15" width="15" height="2.2" rx="1.1" fill="#c7c7cc"/>${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="9" y="${30 + i * 6.2}" width="${i % 3 === 2 ? 30 : 44}" height="2.2" rx="1.1" fill="#d6d6db"/>`).join('')}</svg>`;
function papier(p, zeilen) {
  const t = String(p.titel ?? '').trim().toLowerCase();
  const z = zeilen.filter((x, i) => !(i < 3 && x.t.trim().toLowerCase() === t));
  return `<div class="ge-papier-rahmen"><div class="ge-papier" style="--k:${FARBE[p.art] ?? '#8e8e93'}"><div class="kopf"><i></i><div><b>${esc(p.absender ?? QUELLE[p.quelle] ?? 'Ohne Absender')}</b>${p.absender_zeile ? `<small>${esc(p.absender_zeile)}</small>` : ''}</div></div>
    <h4>${esc(p.titel)}</h4>${z.map((x) => `<p>${x.mark ? `<mark class="${x.mark}">${esc(x.t)}</mark>` : esc(x.t)}</p>`).join('')}</div></div>`;
}
const echt = (p, breite) => (p.dateiArt === 'pdf' ? `<img class="ge-echt" alt="" loading="lazy" src="/api/app/post/seite?ordner=${encodeURIComponent(p.ordner)}&id=${encodeURIComponent(p.id)}&breite=${breite}">`
  : p.dateiArt === 'bild' ? `<img class="ge-echt" alt="" loading="lazy" src="/datei/post/${encodeURIComponent(p.ordner)}/${encodeURIComponent(p.id)}">` : '');
const kachelBild = (p) => (p.dateiArt === 'pdf' || p.dateiArt === 'bild' ? echt(p, 400) : p.vorschau?.length || !p.lose ? papier(p, p.vorschau ?? []) : `<div class="ge-ohne">${sym('file-text')}</div>`);

const naechsteText = (n) => `${tagKurz(n.datum, d.heute)} ${n.was}`;
function etikett(p) {
  const aktiv = !ruhig(p), n = p.naechste;
  if (p.lose && gz?.laeuft && gz.aktuell?.ordner === p.ordner && gz.aktuell?.id === p.id) return ['b', 'Bürohengst liest'];
  if (p.doppelt) return ['n', 'doppelt'];
  if (p.verdacht && aktiv) return ['r', 'Verdacht'];
  if (p.braucht && aktiv) return ['o', 'Braucht dich'];
  if (p.stand === 'neu') return ['b', 'neu'];
  if (p.stand === 'vorgemerkt') return ['g', 'vorgemerkt'];
  if (p.stand === 'im-kalender') return ['g', 'Im Kalender'];
  if (p.stand === 'erledigt') return ['g', 'erledigt'];
  if (n && aktiv && n.tage <= 14) return [n.tage < 0 ? 'r' : 'o', n.art === 'termin' ? tagKurz(n.datum, d.heute) : `bis ${tagKurz(n.datum, d.heute)}`];
  if (p.stand === 'abgelegt') return ['b', 'abgelegt'];
  if (n && aktiv) return ['n', `${n.art === 'termin' ? 'am' : 'bis'} ${datumKurz(n.datum, d.heute)}`];
  return null;
}
const kartenName = (p, vorne) => (!p.absender || p.verdacht || vorne.filter((x) => x.absender === p.absender).length > 1 ? p.titel : p.absender);
function kartenWert(p) {
  if (p.verdacht && !ruhig(p)) return 'nichts getan';
  if (p.entwurf && p.braucht && !ruhig(p)) return 'Entwurf bereit';
  const n = p.naechste;
  if (n?.art === 'zahlung') return n.was;
  if (n?.art === 'termin') return naechsteText(n);
  if (n?.art === 'frist') return `${kurz(n.was, 18)} bis ${datumKurz(n.datum, d.heute)}`;
  const b = p.betraege?.[0]; if (b) return `${euro(b.betrag, b.waehrung)}${b.monatlich ? '/Mon.' : ''}`;
  return p.stand === 'neu' && p.lose ? 'ungelesen' : wannText(p.eingang, d.heute);
}
function fuss(o) {
  const n = o.naechste;
  if (n) return [dringlich(n.tage), naechsteText(n)];
  if (o.rot && o.zahl) return ['leise', 'nichts geöffnet, nichts getan'];
  return ['leise', o.beschreibung ?? (o.zahl ? zahl(o.zahl, 'Schriftstück', 'Schriftstücke') : 'leer')];
}
const brauchtListe = () => d.posten.filter((p) => p.brauchtDich).sort(neuesteZuerst);
const fristenListe = () => d.posten.filter((p) => p.naechste).sort((a, b) => a.naechste.datum.localeCompare(b.naechste.datum) || neuesteZuerst(a, b));
function blaetter() {
  if (st.suche) return (treffer ?? []).map((t) => postenVon(t.ordner, t.id)).filter(Boolean);
  if (st.ansicht === 'braucht') return brauchtListe();
  if (st.ansicht === 'fristen') return fristenListe();
  return d.posten.filter((p) => p.ordner === st.ordner).sort(neuesteZuerst);
}
function karten() {
  const alle = d.ordner.filter((o) => !o.korb && !o.akte); if (st.alle) return alle;
  const zuerst = alle.slice(0, SICHTBAR), fehlt = alle.slice(SICHTBAR).filter((o) => o.braucht);
  return fehlt.length ? [...alle.filter((o) => !fehlt.includes(o)).slice(0, SICHTBAR - fehlt.length), ...fehlt] : zuerst;
}

function links() {
  const r = c.links.querySelector('.ge-rolle')?.scrollTop ?? 0;
  c.links.className = 'feld ge-feld';
  if (!d.eingerichtet) { c.links.innerHTML = `<div class="ge-rolle ge-l"><div class="bh">Ablage</div></div>${buerohengstKasten()}`; return; }
  if (imOrdner()) {
    const liste = [...d.ordner].sort((a, b) => (b.korb - a.korb) || (a.rot - b.rot) || a.name.localeCompare(b.name, 'de'));
    c.links.innerHTML = `<div class="ge-rolle ge-l"><div class="bh">Ordner</div>${liste.map((o) => `<button class="li ge-of${o.id === st.ordner ? ' on' : ''}" data-o="${esc(o.id)}" title="${esc(o.name)}">${o.korb ? sym('inbox') : ordnerBild(o.zahl ? 1 : 0, 26, o.rot)}<span>${esc(o.name)}</span><span class="n">${o.zahl}</span></button>`).join('')}</div>${buerohengstKasten()}`;
  } else {
    const korb = ordnerVon(KORB), li = (v, name, n, o = false) => `<button class="li${!st.suche && st.ansicht === v ? ' on' : ''}" data-v="${v}">${esc(name)}<span class="n${o && n ? ' o' : ''}">${n}</span></button>`;
    const zahlT = (id) => (id === 'rechnungen' ? (tz?.rechnungen ? `${tz.rechnungen} offen` : '') : tz?.[id] ?? '');
    c.links.innerHTML = `<div class="ge-rolle ge-l"><div class="bh">Ablage</div>${li('alle', 'Alle Ordner', d.ordner.filter((o) => !o.korb && !o.akte).length)}${korb ? `<button class="li" data-o="${KORB}">Eingangskorb<span class="n">${korb.zahl}</span></button>` : ''}
      ${li('braucht', 'Braucht dich', brauchtListe().length, true)}${li('fristen', 'Fristen', fristenListe().length)}${A.links()}
      ${sucheLinks()}<div class="bh">Tabellen</div>${TABELLEN.map(([id, name, s]) => `<button class="li ge-ti${inTabelle() && st.tabelle === id ? ' on' : ''}" data-t="${id}">${sym(s)}<span>${esc(name)}</span><span class="n${id === 'rechnungen' && tz?.ueberfaellig ? ' r' : id === 'rechnungen' && tz?.rechnungen ? ' o' : ''}">${esc(zahlT(id))}</span></button>`).join('')}
      <div class="bh">Quellen</div>${d.quellen.map((q) => `<button class="li" data-q="${q.id}" title="${esc(q.name)}: ${esc(q.stand)}">${sym(q.id === 'scanner' ? 'scan-line' : q.id === 'ordner' ? 'folder-open' : 'mail')}${esc(q.id === 'ordner' && !q.verbunden ? 'Ordner verbinden' : q.name)}<i class="ge-punkt${q.verbunden ? ' an' : ''}"></i></button>`).join('')}</div>${buerohengstKasten()}`;
  }
  c.links.querySelector('.ge-rolle').scrollTop = r;
}
function buerohengstKasten() {
  const g = gz; let punkt = 'an', titel = 'Bürohengst bereit', zeile = 'Nichts verlässt den Mac';
  if (!g) { punkt = ''; titel = 'Bürohengst'; }
  else if (!g.gestartet) { punkt = ''; titel = 'Bürohengst aus'; zeile = 'Demo oder Prüfung'; }
  else if (g.laeuft && g.aktuell) { punkt = 'laeuft'; titel = { liest: 'Bürohengst liest', versteht: 'Bürohengst versteht', 'legt ab': 'Bürohengst legt ab' }[g.aktuell.schritt] ?? 'Bürohengst liest'; zeile = `${g.aktuell.id}${g.warteschlange ? ` · noch ${g.warteschlange}` : ''}`; }
  else if (g.fehler) { punkt = 'fehler'; titel = 'Bürohengst wartet'; zeile = g.fehler; }
  else if (!g.selbst) { punkt = ''; titel = 'Bürohengst pausiert'; zeile = 'liest nur auf „Jetzt lesen“'; }
  else zeile = `Lokal · heute ${g.heute?.zahl ?? 0} gelesen`;
  return `<button class="ge-ort ge-gab" data-g title="Bürohengst: Stand und Einstellungen${g && !g.gestartet ? ' (liest hier nicht: Demo oder Prüfung)' : ''}">${sym('cpu')}<b><i class="${punkt}"></i>${esc(titel)}</b><span>${esc(zeile)}</span></button>`;
}
function linksKlick(e) {
  const o = e.target.closest('[data-o]'), v = e.target.closest('[data-v]'), q = e.target.closest('[data-q]'), t = e.target.closest('[data-t]');
  if (e.target.closest('[data-g]')) return buerohengstBlatt();
  if (A.klick(e)) return;
  if (t) return tabelleOeffnen(t.dataset.t);
  if (o) return ordnerOeffnen(o.dataset.o);
  if (v) { sucheLeeren(); st.ansicht = v.dataset.v; sichern(); return alles(); }
  if (q) return quelleZeigen(q.dataset.q);
}
function linksMenue(e) {
  const o = e.target.closest('[data-o]'); if (!o) return; e.preventDefault();
  menueAuf(e.clientX, e.clientY, [{ text: 'Öffnen', icon: 'folder-open', tun: () => ordnerOeffnen(o.dataset.o) }, { text: `Im ${dateiManager} zeigen`, icon: 'folder', tun: () => tun('finder', { ordner: o.dataset.o }) }]);
}

function mitte() {
  c.mitte.className = 'feld ge-feld';
  if (!d.eingerichtet) {
    c.mitte.innerHTML = `<div class="ge-leer">${ordnerBild(0, 120)}<b>Noch keine Ablage</b><p>Bürohengst legt die Post in Ordner wie im ${dateiManager}. Leg die üblichen Ordner an (Eingangskorb, Rechnungen, Behörden, Verträge …), eigene kommen mit „Neuer Ordner“ dazu.</p><button class="kn" id="p-uebliche">Übliche Ordner anlegen</button><p style="font-size:12px">Ort: ${esc(d.ort)}</p></div>`;
    c.mitte.querySelector('#p-uebliche').onclick = async () => { try { const r = await post('/api/app/post/uebliche'); c?.toast(`${r.angelegt.length} Ordner angelegt.`); await laden(true); } catch (x) { c?.toast(x.message, 5000); } };
    return;
  }
  const alt = c.mitte.querySelector('.ge-rolle')?.scrollTop ?? 0;
  if (st.suche) sucheMitte(); else if (A.zeigt()) A.mitte(); else if (istUebersicht()) uebersicht(); else if (inTabelle()) tabelleMitte(); else ordnerInnen();
  const r = c.mitte.querySelector('.ge-rolle'); if (r) r.scrollTop = alt;
}
function uebersicht() {
  const B = brauchtListe(), K = karten(), alle = d.ordner.filter((o) => !o.korb && !o.akte);
  if (!st.wahlOrdner || !alle.some((o) => o.id === st.wahlOrdner)) st.wahlOrdner = K[0]?.id ?? null;
  const banner = B.length ? `<button class="ge-braucht" data-v="braucht">${sym('hand')}<b>${zahl(B.length, 'Posten braucht', 'Posten brauchen')} dich</b><span>${B.slice(0, 3).map((p) => esc(p.titel)).join(' · ')}</span><span class="kn klein">Ansehen</span></button>` : '';
  let inhalt;
  if (st.darE === 'liste') {
    const sp = '28px minmax(0,1.6fr) 70px 60px minmax(0,1fr) minmax(0,1.2fr)';
    inhalt = `<div class="ge-liste" style="--sp:${sp}"><div class="ge-lk"><span></span><span>Ordner</span><span class="re">Stück</span><span class="re">neu</span><span class="re">Offen</span><span>Nächste Fälligkeit</span></div>
      ${(st.alle ? alle : K).map((o) => { const n = o.naechste; return `<button class="ge-lz${o.id === st.wahlOrdner ? ' on' : ''}" data-o="${esc(o.id)}">${ordnerBild(o.zahl ? 1 : 0, 24, o.rot)}<b>${esc(o.name)}${o.braucht ? ` <span class="ge-badge${o.rot ? ' r' : ''}">${o.braucht}</span>` : ''}</b><span class="re">${o.zahl}</span><span class="re">${o.neu || ''}</span><span class="re">${o.offen.zahl ? euro(o.offen.summe) : ''}</span><span>${n ? `${esc(naechsteText(n))}` : ''}</span></button>`; }).join('')}</div>`;
  } else {
    inhalt = `<div class="ge-karten">${K.map((o) => {
      const vorne = o.vorne.map((id) => postenVon(o.id, id)).filter(Boolean), [fk, ft] = fuss(o);
      return `<button class="ge-oc${o.id === st.wahlOrdner ? ' on' : ''}${o.rot ? ' rot' : ''}" data-o="${esc(o.id)}"><span class="lasche"></span><div class="ruecken"><div class="vorne">
        <div class="kopfz"><b>${esc(o.name)}</b><span>${o.zahl} Stück${o.neu ? ` · ${o.neu} neu` : ''}</span>${o.braucht ? `<span class="ge-badge${o.rot ? ' r' : ''}">${o.braucht}</span>` : ''}</div>
        ${vorne.length ? vorne.map((p) => `<div class="blatt"><span>${esc(kartenName(p, vorne))}</span><em>${esc(kartenWert(p))}</em></div>`).join('') : '<div class="leer">Noch leer. Zieh Dateien hierher.</div>'}
        <div class="fuss ${fk}">${esc(ft)}</div></div></div></button>`;
    }).join('')}</div>`;
  }
  const mehr = alle.length > SICHTBAR ? `<button class="ge-alle" id="p-alle">${st.alle ? 'Weniger anzeigen' : `Alle ${alle.length} Ordner anzeigen`}</button>` : '';
  c.mitte.innerHTML = `<div class="ge-rolle"><div class="ge-e">${banner}${A.karten()}${A.daten()?.akten.length ? '<div class="ge-ak-kopf"><b>Ordner</b></div>' : ''}${inhalt}${mehr}</div></div>`;
  c.mitte.querySelector('#p-alle')?.addEventListener('click', () => { st.alle = !st.alle; mitte(); });
}
function ordnerInnen() {
  const L = blaetter(), o = imOrdner() ? ordnerVon(st.ordner) : null;
  if (!L.some((p) => gleich(st.wahl, p))) st.wahl = L[0] ? { ordner: L[0].ordner, id: L[0].id } : null;
  const titel = st.suche ? `Suche „${esc(st.suche)}“` : o ? esc(o.name) : st.ansicht === 'braucht' ? 'Braucht dich' : 'Fristen';
  const hinweis = st.suche ? zahl(L.length, 'Treffer', 'Treffer') : o ? [zahl(L.length, 'Schriftstück', 'Schriftstücke'), o.neu && `${o.neu} neu`, 'neueste zuerst'].filter(Boolean).join(' · ')
    : st.ansicht === 'braucht' ? `${zahl(L.length, 'Posten', 'Posten')} · neueste zuerst` : `${zahl(L.length, 'Posten', 'Posten')} · nächste zuerst`;
  const quer = !o;
  let inhalt;
  if (!L.length) inhalt = `<div class="ge-leer">${st.suche ? sym('search') : o ? ordnerBild(0, 96, o.rot) : sym(st.ansicht === 'braucht' ? 'hand' : 'calendar')}<b>${st.suche ? 'Nichts gefunden' : o ? 'Der Ordner ist leer' : st.ansicht === 'braucht' ? 'Nichts braucht dich gerade' : 'Keine offenen Fristen'}</b><p>${st.suche ? 'Gesucht wird in Titel, Absender, Inhalt und Dateiname.' : o ? `„Hinzufügen“ legt Dateien hinein, oder zieh sie aus dem ${dateiManager} hierher.` : 'Hier erscheint, was Bürohengst findet.'}</p></div>`;
  else if (st.darF === 'liste') {
    const sp = `30px minmax(0,1.7fr) minmax(0,1fr)${quer ? ' minmax(0,.9fr)' : ''} 64px 90px minmax(0,1fr)`;
    inhalt = `<div class="ge-liste" style="--sp:${sp}"><div class="ge-lk"><span></span><span>Titel</span><span>Absender</span>${quer ? '<span>Ordner</span>' : ''}<span>Eingang</span><span class="re">Betrag</span><span>Frist und Stand</span></div>
      ${L.map((p) => { const t = etikett(p), b = p.betraege?.[0]; return `<button class="ge-lz${gleich(st.wahl, p) ? ' on' : ''}" data-o="${esc(p.ordner)}" data-id="${esc(p.id)}">${mini(p)}<b>${esc(p.titel)}</b><span>${esc(p.absender ?? QUELLE[p.quelle] ?? '')}</span>${quer ? `<span>${esc(p.ordner)}</span>` : ''}<span>${esc(wannText(p.eingang, d.heute))}</span><span class="re">${b ? `${euro(b.betrag, b.waehrung)}${b.monatlich ? '/Mon.' : ''}` : ''}</span><span>${t ? `<span class="ge-tag ${t[0]}">${esc(t[1])}</span>` : ''}</span></button>`; }).join('')}</div>`;
  } else {
    inhalt = `<div class="ge-blaetter">${L.map((p) => { const t = etikett(p), w = ordnerVon(p.ordner); return `<button class="ge-bk${gleich(st.wahl, p) ? ' on' : ''}" data-o="${esc(p.ordner)}" data-id="${esc(p.id)}"><div class="seite">${kachelBild(p)}</div>${t ? `<span class="ge-tag ${t[0]}">${esc(t[1])}</span>` : ''}
      <b title="${esc(p.titel)}">${esc(p.titel)}</b><small><span>${esc(p.absender ?? QUELLE[p.quelle] ?? '')}</span><span>${esc(wannText(p.eingang, d.heute))}</span></small>${quer ? `<span class="wo">${ordnerBild(1, 16, w?.rot)}${esc(p.ordner)}</span>` : ''}</button>`; }).join('')}</div>`;
  }
  c.mitte.innerHTML = `<div class="ge-pfad"><button class="zurueck" id="p-zurueck" title="Alle Ordner (Esc)">${sym('folder')}Ordner</button>${sym('chevron-right')}<b>${titel}</b><span>${hinweis}</span></div><div class="ge-rolle"><div class="ge-f">${inhalt}</div></div>`;
  c.mitte.querySelector('#p-zurueck').onclick = zurUebersicht;
}
function mitteKlick(e) {
  const so = e.target.closest('[data-sort]');
  if (A.klick(e)) return;
  if (so && inTabelle()) { const k = so.dataset.sort, alt = st.tSort[st.tabelle]; st.tSort[st.tabelle] = alt?.k === k ? (alt.ab ? null : { k, ab: true }) : { k, ab: false }; sichern(); return mitte(); }
  const b = e.target.closest('[data-id]'), o = e.target.closest('[data-o]'), v = e.target.closest('[data-v]');
  if (b) { st.wahl = { ordner: b.dataset.o, id: b.dataset.id }; sichern(); markieren(); return rechts(); }
  if (o) { st.wahlOrdner = o.dataset.o; sichern(); markieren(); return rechts(); }
  if (v) { st.ansicht = v.dataset.v; sichern(); alles(); }
}
function mitteDoppel(e) {
  const b = e.target.closest('[data-id]'), o = e.target.closest('[data-o]');
  if (b) return tun('oeffnen', { ordner: b.dataset.o, id: b.dataset.id });
  if (o) ordnerOeffnen(o.dataset.o);
}
function mitteMenue(e) {
  if (A.menue(e)) return;
  const b = e.target.closest('[data-id]'), o = e.target.closest('[data-o]'); if (!b && !o) return;
  e.preventDefault();
  if (b) { const w = { ordner: b.dataset.o, id: b.dataset.id }; st.wahl = w; markieren(); rechts(); return menueAuf(e.clientX, e.clientY, postenMenue(postenVon(w.ordner, w.id), e)); }
  st.wahlOrdner = o.dataset.o; markieren(); rechts();
  menueAuf(e.clientX, e.clientY, [{ text: 'Öffnen', icon: 'folder-open', tun: () => ordnerOeffnen(o.dataset.o) }, { text: `Im ${dateiManager} zeigen`, icon: 'folder', tun: () => tun('finder', { ordner: o.dataset.o }) }]);
}
function postenMenue(p, e) {
  if (!p) return [];
  const w = { ordner: p.ordner, id: p.id }, aktiv = !ruhig(p);
  return [{ text: 'Original öffnen', icon: 'external-link', tun: () => tun('oeffnen', w) }, { text: 'In anderen Ordner legen …', icon: 'folder-open', tun: () => ordnerWahl(p, e.clientX, e.clientY) },
    ...(p.lose ? [] : [{ text: aktiv ? 'Als erledigt markieren' : 'Wieder offen', icon: aktiv ? 'check' : 'rotate-ccw', tun: () => standSetzen(p, aktiv ? 'erledigt' : 'gelesen') }]),
    '-', { text: `Im ${dateiManager} zeigen`, icon: 'folder', tun: () => tun('finder', w) }];
}
function markieren() {
  c.mitte.querySelectorAll('[data-id]').forEach((k) => k.classList.toggle('on', gleich(st.wahl, { ordner: k.dataset.o, id: k.dataset.id })));
  if (istUebersicht()) c.mitte.querySelectorAll('.ge-oc[data-o], .ge-lz[data-o]').forEach((k) => k.classList.toggle('on', k.dataset.o === st.wahlOrdner));
}

const TABELLEN = [['rechnungen', 'Rechnungen', 'receipt'], ['belege', 'Belege', 'wallet'], ['abos', 'Abos und Verträge', 'repeat'], ['fristen', 'Fristen und Termine', 'calendar']];
const SPALTEN = {
  rechnungen: [['eingang', 'Eingang', 'd'], ['aussteller', 'Aussteller'], ['titel', 'Worum'], ['betrag', 'Betrag', 'e'], ['faellig', 'Fällig', 'f'], ['stand', 'Stand', 's'], ['ordner', 'Ordner', 'k']],
  belege: [['datum', 'Datum', 'd'], ['aussteller', 'Von'], ['titel', 'Worum'], ['art', 'Art', 'a'], ['betrag', 'Betrag', 'e'], ['ordner', 'Ordner', 'k']],
  abos: [['aussteller', 'Anbieter'], ['titel', 'Worum'], ['betrag', 'Betrag', 'e'], ['rhythmus', 'Rhythmus', 'k'], ['proMonat', 'Je Monat', 'e'], ['kuendigen', 'Kündigen bis', 'f'], ['ordner', 'Ordner', 'k']],
  fristen: [['datum', 'Datum', 'f'], ['uhr', 'Uhrzeit', 'k'], ['art', 'Art', 'a'], ['was', 'Was'], ['aussteller', 'Von'], ['stand', 'Stand', 's'], ['ordner', 'Ordner', 'k']],
};
const BREITEN = { rechnungen: '58px minmax(0,1.15fr) minmax(0,1.5fr) 96px 108px 100px minmax(0,.8fr)', belege: '58px minmax(0,1.2fr) minmax(0,1.6fr) 124px 96px minmax(0,.8fr)',
  abos: 'minmax(0,1.2fr) minmax(0,1.4fr) 92px 100px 92px 112px minmax(0,.8fr)', fristen: '112px 64px 74px minmax(0,1.6fr) minmax(0,1fr) 92px minmax(0,.8fr)' };
const EINHEIT = { rechnungen: ['Rechnung', 'Rechnungen'], belege: ['Beleg', 'Belege'], abos: ['Vertrag', 'Verträge'], fristen: ['Eintrag', 'Einträge'] };
const STANDTON = { offen: 'b', 'überfällig': 'r', vorgemerkt: 'g', bezahlt: 'g', erledigt: 'g', abgelegt: 'n', Verdacht: 'r' };
function tabZeilen() {
  if (!tab || tab.art !== st.tabelle) return [];
  let z = tab.zeilen;
  if (tab.art === 'rechnungen' && st.tFilter.rechnungen === 'offen') z = z.filter((x) => ['offen', 'überfällig', 'vorgemerkt'].includes(x.stand));
  if (tab.art === 'fristen' && st.tFilter.fristen === 'kommend') z = z.filter((x) => x.tage >= 0 && x.stand === 'offen');
  const so = st.tSort?.[tab.art];
  if (so?.k) { const r = so.ab ? -1 : 1; z = [...z].sort((a, b) => { const x = a[so.k], y = b[so.k]; if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'de', { numeric: true })) * r; }); }
  return z;
}
function zelle(z, [k, , t]) {
  const v = z[k];
  if (t === 'e') return `<span class="re">${v == null ? '' : `${euro(v, z.waehrung)}`}</span>`;
  if (t === 'd') return `<span class="klein">${v ? datumKurz(v, d.heute) : ''}</span>`;
  if (t === 'f') {
    if (!v) return '<span class="klein">–</span>';
    const tage = tageZwischen(d.heute, v), offen = !['bezahlt', 'erledigt', 'abgelegt', 'Verdacht'].includes(z.stand) && !z.verdacht, ton = offen ? dringlich(tage) : '';
    return `<span class="ge-frist${ton ? ` ${ton}` : ''}">${esc(tagKurz(v, d.heute))}${z.uhr && k === 'datum' ? '' : ''}${ton ? `<small>${esc(bisText(tage))}</small>` : ''}</span>`;
  }
  if (t === 's') return `<span><span class="ge-tag ${STANDTON[v] ?? 'n'}">${esc(v ?? '')}</span>${z.vorgemerkt ? '<small class="klein"> · vorgemerkt</small>' : ''}</span>`;
  if (t === 'a') return `<span><span class="ge-tag n">${esc(v ?? '')}</span></span>`;
  if (t === 'k') return `<span class="klein">${esc(v ?? '')}</span>`;
  return `<span title="${esc(v ?? '')}">${esc(v ?? '')}</span>`;
}
function tabelleMitte() {
  const [id, name, s] = TABELLEN.find(([x]) => x === st.tabelle) ?? TABELLEN[0], L = tabZeilen(), sp = SPALTEN[id], so = st.tSort?.[id], [e1, eN] = EINHEIT[id];
  if (L.length && !L.some((z) => gleich(st.wahl, z))) st.wahl = { ordner: L[0].ordner, id: L[0].id };
  const bereit = tab?.art === id, n = (x) => `${x} ${x === 1 ? e1 : eN}`;
  const kacheln = bereit ? tab.summen.map((k) => `<div class="ge-k${k.ton ? ` ${k.ton}` : ''}"><span>${esc(k.name)}</span><b>${k.wert == null ? k.zahl : esc(euro(k.wert))}</b><small>${k.wert == null ? (k.zahl === 1 ? e1 : eN) : esc(k.zahl ? n(k.zahl) : 'keine')}</small></div>`).join('') : '';
  const filter = id === 'rechnungen' ? (st.tFilter.rechnungen === 'offen' ? 'offen und vorgemerkt' : 'alle') : id === 'fristen' ? (st.tFilter.fristen === 'kommend' ? 'kommende' : 'alle') : 'alle';
  const kopf = sp.map(([k, t, art]) => `<button class="${art === 'e' ? 're ' : ''}${so?.k === k ? `sort${so.ab ? ' ab' : ''}` : ''}" data-sort="${k}">${esc(t)}</button>`).join('');
  const zeilen = L.map((z) => `<button class="ge-tz${gleich(st.wahl, z) ? ' on' : ''}${['bezahlt', 'erledigt', 'abgelegt', 'Verdacht'].includes(z.stand) || z.verdacht || (id === 'fristen' && z.tage < 0) ? ' ruhig' : ''}" data-o="${esc(z.ordner)}" data-id="${esc(z.id)}">${sp.map((x) => zelle(z, x)).join('')}</button>`).join('');
  const leer = !bereit ? '<div class="ge-leer"><p>Tabelle wird gerechnet …</p></div>'
    : !L.length ? `<div class="ge-leer">${sym(s)}<b>${tab.zeilen.length ? 'Nichts in dieser Auswahl' : `Noch keine ${eN}`}</b><p>${tab.zeilen.length ? '„Alle“ oben zeigt auch Erledigtes.' : 'Sobald Bürohengst Post mit Beträgen oder Fristen liest, steht sie hier. Hinzufügen oder in den Eingangskorb legen.'}</p></div>` : '';
  const fremd = bereit && tab.fremd ? ` · ${tab.fremd} in fremder Währung, nicht in den Summen` : '';
  c.mitte.innerHTML = `<div class="ge-pfad"><button class="zurueck" id="p-zurueck" title="Alle Ordner (Esc)">${sym('folder')}Ordner</button>${sym('chevron-right')}<b>${esc(name)}</b><span>${bereit ? `${n(L.length)} · ${filter}` : ''}</span></div>
    <div class="ge-rolle"><div class="ge-t">${kacheln ? `<div class="ge-kacheln">${kacheln}</div>` : ''}
      ${leer || `<div class="ge-tab" style="--sp:${BREITEN[id]}"><div class="ge-tk">${kopf}</div>${zeilen}</div>`}
      <div class="ge-tfuss"><span>Summen rechnet der Code in Cent · Verdächtiges zählt nicht${fremd}</span><span class="rechts">${id === 'fristen' && dateiManager === 'Finder' ? '<button data-abo title="Fristen und Termine im Kalender-Programm des Mac abonnieren; er holt sie von selbst wieder">Im Kalender abonnieren</button>' : ''}<button data-sichern="csv">Als CSV sichern</button><button data-sichern="xlsx">Als Excel sichern</button></span></div></div></div>`;
  c.mitte.querySelector('#p-zurueck').onclick = zurUebersicht;
  c.mitte.querySelector('[data-abo]')?.addEventListener('click', kalenderAbonnieren);
  c.mitte.querySelectorAll('[data-sichern]').forEach((k) => { k.onclick = async () => { try { const r = await post('/api/app/tabellen/sichern', { art: id, format: k.dataset.sichern }); c?.toast(`„${r.name}“ liegt in Downloads.`, 5000); } catch (e) { c?.toast(e.message, 5000); } }; });
}
async function tabelleLaden(id = st.tabelle) {
  try { const t = await api(`/api/app/tabellen?art=${encodeURIComponent(id)}`); if (!c || st.tabelle !== id) return; tab = t; if (inTabelle()) { mitte(); rechts(); } } catch (e) { c?.toast(e.message, 4000); }
}
function tabelleOeffnen(id) {
  sucheLeeren(); st.ansicht = 'tabelle'; st.tabelle = TABELLEN.some(([x]) => x === id) ? id : 'rechnungen'; einzeln = null;
  if (tab?.art !== st.tabelle) tab = null;
  sichern(); alles(); tabelleLaden();
}
async function tabellenDatei() {
  try { const r = await post('/api/app/tabellen/oeffnen', {}); c?.toast(r.probe ? 'Tabellen.xlsx ist geschrieben.' : 'Tabellen.xlsx öffnet sich (Excel oder Numbers).'); } catch (e) { c?.toast(e.message, 5000); }
}

async function buerohengstBlatt() {
  let regeln = []; try { regeln = (await api('/api/app/buerohengst/regeln')).regeln; } catch { }
  const g = gz ?? {}, m = g.modell ?? {}, gl = [...new Map(regeln.map((r) => [`${r.name}|${r.ordner}`, r])).values()];
  const zustand = !g.gestartet ? 'aus (Demo oder Prüfung)' : g.laeuft && g.aktuell ? `liest „${g.aktuell.id}“${g.warteschlange ? `, danach noch ${g.warteschlange}` : ''}` : g.fehler ? `wartet: ${g.fehler}` : g.selbst ? 'bereit, liest neue Post von selbst' : 'pausiert, liest nur auf „Jetzt lesen“';
  const stand = `${m.geladen ? `geladen${m.speicherGB ? ` (${String(m.speicherGB.toFixed(1)).replace('.', ',')} GB)` : ''}` : m.startet ? 'lädt' : 'nicht geladen, lädt bei neuer Post'}`;
  const modell = m.lokal ? `${m.name} über die Local Engine · ${stand}` : m.extern ? `${m.name} über ${m.adresse}` : `${m.name ?? 'Gemma 4 12B'} · ${stand}`;
  lesen({ titel: 'Bürohengst', text: 'Er liest neue Post mit dem lokalen Modell, prüft jeden Wert im Code und legt das Schriftstück in den passenden Ordner. Zahlen, verschicken und löschen kann er nicht.',
    html: `<div class="ge-blatt-zeilen"><div class="ge-zl"><span>Stand</span><b>${esc(zustand)}</b></div><div class="ge-zl"><span>Modell</span><b>${esc(modell)}</b></div>
      <div class="ge-zl"><span>Heute gelesen</span><b>${g.heute?.zahl ?? 0} ${g.heute?.zahl === 1 ? 'Schriftstück' : 'Schriftstücke'}${g.heute?.zahl ? ` <small>${String(g.heute.sek).replace('.', ',')} s zusammen</small>` : ''}</b></div>
      <div class="ge-zl"><span>Ablage</span><b>${esc(d?.ort ?? '')} <small>am Mac, nichts verlässt ihn</small></b></div>
      <label class="ge-zl ge-schalter"><span>Neue Post von selbst lesen</span><b><input type="checkbox" id="g-selbst"${g.selbst !== false ? ' checked' : ''}></b></label></div>
      ${g.letzte?.length ? `<div class="dh2">Zuletzt gelesen</div><div class="ge-blatt-zeilen">${g.letzte.slice(0, 5).map((x) => `<button class="ge-zl ge-zl-knopf" data-letzt="${esc(x.ordner)}|${esc(x.id)}"><span>${esc(x.titel ?? x.id)}</span><b>${esc(x.ordner)} <small>${String(x.sek).replace('.', ',')} s</small></b></button>`).join('')}</div>` : ''}
      <div class="dh2">Gelernt aus deinem Ordnen</div><div class="ge-blatt-zeilen">${gl.length ? gl.map((r) => `<div class="ge-zl"><span>${esc(r.name)}</span><b>→ ${esc(r.ordner)} <button class="kn leer klein" data-vergessen="${esc(r.name)}">Vergessen</button></b></div>`).join('') : '<p class="ge-notiz">Noch nichts. Legst du ein Schriftstück in einen anderen Ordner, kommt Post dieses Absenders künftig dorthin.</p>'}</div>`,
    knoepfe: [{ text: 'Jetzt lesen', haupt: true, tun: async () => { if (g.gestartet === false) { c?.toast('Bürohengst liest in dieser Umgebung nicht (Demo oder Prüfung).', 4000); return false; } const r = await post('/api/app/buerohengst/lesen', {}); c?.toast(r.warteschlange ? `Bürohengst liest ${r.warteschlange} ${r.warteschlange === 1 ? 'Schriftstück' : 'Schriftstücke'}.` : 'Nichts Ungelesenes da.'); laden(true); } },
      ...(m.geladen && (!m.extern || m.lokal) ? [{ text: 'Modell entladen', tun: async () => { await post('/api/app/buerohengst/entladen', {}); c?.toast('Das Modell ist aus dem Speicher.'); laden(true); } }] : [])] });
  const b = document.querySelector('.ge-blatt-schleier + .web-blatt'); if (!b) return;
  b.querySelector('#g-selbst')?.addEventListener('change', async (e) => { try { const r = await post('/api/app/buerohengst/einstellen', { selbst: e.target.checked }); c?.toast(r.selbst ? 'Bürohengst liest neue Post wieder von selbst.' : 'Bürohengst liest nur noch auf „Jetzt lesen“.'); laden(true); } catch (x) { c?.toast(x.message, 4000); } });
  b.addEventListener('click', async (e) => {
    const l = e.target.closest('[data-letzt]'), v = e.target.closest('[data-vergessen]');
    if (l) { const [o, id] = l.dataset.letzt.split('|'); document.querySelector('.ge-blatt-schleier')?.click(); if (!postenVon(o, id)) await laden(true); st.wahl = { ordner: o, id }; return ordnerOeffnen(o, { behalten: true }); }
    if (v) { try { const r = regeln.find((x) => x.name === v.dataset.vergessen); await post('/api/app/buerohengst/regel-weg', { schluessel: r?.schluessel ?? v.dataset.vergessen }); v.closest('.ge-zl').remove(); c?.toast(`Bürohengst hat „${v.dataset.vergessen}“ vergessen.`); } catch (x) { c?.toast(x.message, 4000); } }
  });
}

function rechts() {
  c.rechts.className = 'feld ge-feld';
  if (!d.eingerichtet) { c.rechts.innerHTML = ''; return; }
  if (st.suche) return sucheRechts();
  if (A.zeigt()) { A.rechts(); c.rechts.onclick = A.rechtsKlick; return; }
  if (istUebersicht()) return rechtsOrdner();
  const p = st.wahl && postenVon(st.wahl.ordner, st.wahl.id);
  if (!p) { c.rechts.innerHTML = `<div class="ge-leer">${sym('file-text')}<p>Kein Schriftstück gewählt.</p></div>`; return; }
  if (!einzeln || !gleich(st.wahl, einzeln)) einzeln = null;
  rechtsPosten(p);
  if (!einzeln) einzelnLaden(p);
}
function rechtsOrdner() {
  const o = ordnerVon(st.wahlOrdner); if (!o) { c.rechts.innerHTML = ''; return; }
  const zuletzt = o.zuletzt.map((id) => postenVon(o.id, id)).filter(Boolean), n = o.naechste;
  c.rechts.innerHTML = `<div class="ge-ins"><div class="ge-ins-kopf">${ordnerBild(Math.min(3, o.zahl), 120, o.rot)}<h3>${esc(o.name)}</h3><p>${zahl(o.zahl, 'Schriftstück', 'Schriftstücke')}${o.neuHeute ? ` · ${o.neuHeute} neu heute` : o.neu ? ` · ${o.neu} neu` : ''}</p></div>
    <div>${o.offen.zahl ? `<div class="ge-zl"><span>Offen</span><b>${euro(o.offen.summe)} · ${zahl(o.offen.zahl, 'Zahlung', 'Zahlungen')}</b></div>` : ''}
      ${n ? `<div class="ge-zl"><span>Nächste Fälligkeit</span><b>${esc(naechsteText(n))}${dringlich(n.tage) ? ` <span class="ge-tag ${dringlich(n.tage)}">${bisText(n.tage)}</span>` : ''}</b></div>` : ''}
      ${o.braucht ? `<div class="ge-zl"><span>Braucht dich</span><b>${zahl(o.braucht, 'Posten', 'Posten')}</b></div>` : ''}
      ${o.offen.zahl ? '<div class="ge-zl"><span>Zahlst du selbst</span><b>Bürohengst merkt nur vor</b></div>' : ''}
      ${!o.zahl ? '<div class="ge-zl"><span>Inhalt</span><b>leer</b></div>' : ''}</div>
    ${zuletzt.length ? `<div><div class="dh2">Zuletzt hineingelegt<button data-oeffnen>Alle ${o.zahl}</button></div>${zuletzt.map((p) => { const b = p.betraege?.[0]; return `<button class="zeile-mini" data-o="${esc(p.ordner)}" data-id="${esc(p.id)}">${mini(p)}<span><b>${esc(p.absender ?? p.titel)}</b><small>${esc([p.absender ? p.titel : QUELLE[p.quelle], wannText(p.eingang, d.heute)].filter(Boolean).join(' · '))}</small></span>${b ? `<em>${euro(b.betrag, b.waehrung)}${b.monatlich ? '/Mon.' : ''}</em>` : ''}</button>`; }).join('')}</div>` : ''}
    <div class="akt"><button class="kn haupt" data-oeffnen>Öffnen</button><button class="kn" data-finder>Im ${dateiManager} zeigen</button></div></div>`;
  c.rechts.onclick = (e) => {
    const z = e.target.closest('.zeile-mini');
    if (z) { st.wahl = { ordner: z.dataset.o, id: z.dataset.id }; return ordnerOeffnen(o.id, { behalten: true }); }
    if (e.target.closest('[data-oeffnen]')) return ordnerOeffnen(o.id);
    if (e.target.closest('[data-finder]')) return tun('finder', { ordner: o.id });
  };
}
function wertZeilen(p) {
  const z = [], tg = (t) => (t !== undefined && !ruhig(p) && !p.verdacht && dringlich(t) ? ` <span class="ge-tag ${dringlich(t)}">${bisText(t)}</span>` : '');
  for (const b of p.betraege) {
    const art = b.art ?? 'rechnung';
    z.push(`<div class="ge-zl"><span class="ge-lang">${esc(b.was)}</span><b class="ge-ganz">${euro(b.betrag, b.waehrung)}${RHYTHMUS[b.rhythmus] ?? (b.monatlich ? '/Mon.' : '')}</b></div>`);
    if (b.faellig && art === 'rechnung') z.push(`<div class="ge-zl"><span>Zahlen bis</span><b>${tagKurz(b.faellig, d.heute)}${tg(b.tage)}</b></div>`);
    if (b.datum && art !== 'rechnung') z.push(`<div class="ge-zl"><span>${{ bezahlt: 'Bezahlt am', gutschrift: 'Gutgeschrieben am', abbuchung: 'Abbuchung am', laufend: 'Gilt ab' }[art] ?? 'Datum'}</span><b>${tagKurz(b.datum, d.heute)}</b></div>`);
    if (b.zweck) z.push(`<div class="ge-zl"><span>Zweck</span><b>${esc(b.zweck)}</b></div>`);
    if (b.iban) z.push(`<div class="ge-zl"><span>IBAN</span><b>${esc(ibanSchoen(b.iban))} <small class="${b.ibanOk ? 'ok' : 'falsch'}">${b.ibanOk ? 'Prüfziffer stimmt' : 'Prüfziffer falsch'}</small></b></div>`);
  }
  for (const f of p.fristen) z.push(`<div class="ge-zl" title="${esc(f.grundlage ?? '')}"><span class="ge-lang">${esc(f.was)} bis</span><b class="ge-ganz">${tagKurz(f.datum, d.heute)}${tg(f.tage)}</b></div>`);
  for (const t of p.termine) z.push(`<div class="ge-zl"><span class="ge-lang">${esc(t.was)}</span><b>${tagKurz(t.datum, d.heute)}${t.uhr ? ` ${t.uhr}` : ''}${t.ort ? ` <small>${esc(t.ort)}</small>` : ''}${t.tage >= 0 ? tg(t.tage) : ''}</b></div>`);
  return z.join('');
}
function rechtsPosten(p) {
  const e = einzeln && gleich(st.wahl, einzeln) ? einzeln : null, aktiv = !ruhig(p), w = { ordner: p.ordner, id: p.id };
  const offen = c.rechts.querySelector('.ge-gross')?.classList.contains('auf') && c.rechts.dataset.p === `${p.ordner}/${p.id}`;
  const bild = p.dateiArt === 'pdf' || p.dateiArt === 'bild' ? echt(p, 900) : e ? papier(p, e.zeilen) : papier(p, p.vorschau ?? []);
  const meta = [p.quelle === 'mail' ? `Mail${p.konto && KONTO[p.konto] ? ` über ${KONTO[p.konto]}` : ''}` : p.quelle === 'scan' ? 'Brief, gescannt' : QUELLE[p.quelle] ?? 'Datei',
    `${wannText(p.eingang, d.heute)}${uhrzeit(p.eingang) ? ` ${uhrzeit(p.eingang)}` : ''}`, `liegt in ${p.ordner}`].filter(Boolean).join(' · ');
  const knoepfe = [];
  const zahlbar = aktiv && p.betraege.some((b) => (b.art ?? 'rechnung') === 'rechnung' && b.faellig && !b.monatlich) && !p.verdacht && !p.doppelt;
  const liestJetzt = p.lose && gz?.laeuft && gz.aktuell?.ordner === p.ordner && gz.aktuell?.id === p.id;
  if (p.lose && !liestJetzt) knoepfe.push(['haupt', 'lesen', 'Jetzt lesen']);
  if (zahlbar && p.stand !== 'vorgemerkt') knoepfe.push(['haupt', 'vormerken', 'Zahlung vormerken']);
  if (p.stand === 'vorgemerkt') knoepfe.push(['', 'aufheben', 'Vormerkung aufheben']);
  if (p.entwurf) knoepfe.push([knoepfe.some((k) => k[0] === 'haupt') ? '' : 'haupt', 'entwurf', 'Entwurf ansehen']);
  if (!knoepfe.some((k) => k[0] === 'haupt') && p.datei) knoepfe.push(['haupt', 'oeffnen', 'Original öffnen']);
  const leise = [p.datei && !knoepfe.some((k) => k[1] === 'oeffnen') && ['oeffnen', 'Original öffnen'], ['verschieben', 'In anderen Ordner legen'],
    !p.lose && (aktiv ? ['erledigt', 'Erledigt'] : ['offen', 'Wieder offen']), p.verdacht && ['keinverdacht', 'Kein Verdacht'], !p.lose && p.buerohengst && ['neulesen', 'Neu lesen'], ['finder', `Im ${dateiManager} zeigen`]].filter(Boolean);
  const gelesen = p.buerohengst ? `<div class="ge-zl"><span>Gelesen von</span><b>Bürohengst${p.buerohengst.sek != null ? ` · ${String(p.buerohengst.sek).replace('.', ',')} s` : ''}${p.buerohengst.grund ? ` <small>${esc(p.buerohengst.grund)}</small>` : ''}</b></div>` : '';
  const ungelesen = liestJetzt ? `Bürohengst liest ${p.dateiArt === 'mail' ? 'diese Mail' : 'diese Datei'} gerade (${esc(gz.aktuell.schritt)}).`
    : gz && !gz.gestartet ? 'Bürohengst liest in dieser Umgebung nicht (Demo oder Prüfung).'
    : gz?.selbst === false ? 'Bürohengst liest gerade nicht von selbst. „Jetzt lesen“ startet ihn.' : `Bürohengst liest ${p.dateiArt === 'mail' ? 'diese Mail' : 'diese Datei'} gleich von selbst.`;
  c.rechts.dataset.p = `${p.ordner}/${p.id}`;
  clearTimeout(gesehenUhr);
  if (p.stand === 'neu' && !p.lose) gesehenUhr = setTimeout(() => { if (c && gleich(st.wahl, p) && !document.hidden) post('/api/app/post/stand', { ordner: p.ordner, id: p.id, stand: 'gelesen' }).then(() => laden(true)).catch(() => {}); }, 1500);
  c.rechts.innerHTML = `<div class="ge-ins"><div class="ge-gross${offen ? ' auf' : ''}">${bild}${p.dateiArt === 'pdf' || p.dateiArt === 'bild' ? '' : '<button class="mehr" data-mehr>Ganzes Blatt</button>'}</div>
    <div><h3 class="t">${esc(p.titel)}</h3><div class="mt">${esc(meta)}</div></div>
    ${p.verdacht && aktiv ? `<div class="kasten r"><b>Verdacht.</b> ${esc(p.verdacht)}</div>` : ''}
    ${p.braucht && aktiv ? `<div class="kasten o"><b>Braucht dich.</b> ${esc(p.braucht)}</div>` : ''}
    ${p.doppelt ? `<div class="kasten"><b>Doppelt.</b> Dasselbe Schriftstück liegt schon in „${esc(p.doppelt.ordner)}“. Es zählt in den Tabellen nur einmal. <button class="kn leer klein" data-tun="doppelt">Ansehen</button></div>` : ''}
    ${p.lose ? `<div class="kasten">${ungelesen}</div>` : p.worum ? `<div class="kasten">${esc(p.worum)}</div>` : ''}
    <div>${wertZeilen(p)}<div class="ge-zl"><span>Stand</span><b>${esc(STAND[p.stand] ?? p.stand)}${p.lose ? ' <small>ungelesen</small>' : ''}</b></div>${gelesen}</div>
    ${p.buerohengst?.hinweise?.length ? `<div class="ge-hinweise">${p.buerohengst.hinweise.map((h) => `<span>${esc(h)}</span>`).join('')}</div>` : ''}
    ${knoepfe.length ? `<div class="akt">${knoepfe.map(([k, id, t]) => `<button class="kn${k ? ` ${k}` : ''}" data-tun="${id}">${esc(t)}</button>`).join('')}</div>` : ''}
    <div class="akt2">${leise.map(([id, t]) => `<button class="kn leer klein" data-tun="${id}">${esc(t)}</button>`).join('')}</div></div>`;
  c.rechts.onclick = (ev) => {
    if (ev.target.closest('[data-mehr]')) { c.rechts.querySelector('.ge-gross')?.classList.add('auf'); return; }
    const k = ev.target.closest('[data-tun]'); if (!k) return;
    const was = k.dataset.tun;
    if (was === 'vormerken') return standSetzen(p, 'vorgemerkt', 'Vorgemerkt. Bezahlen tust du selbst, Bürohengst erinnert nur.');
    if (was === 'aufheben') return standSetzen(p, 'gelesen', 'Vormerkung aufgehoben.');
    if (was === 'erledigt') return standSetzen(p, 'erledigt', 'Als erledigt markiert.');
    if (was === 'offen') return standSetzen(p, 'gelesen', 'Wieder offen.');
    if (was === 'entwurf') return entwurfZeigen(p);
    if (was === 'lesen') return buerohengstLesen({});
    if (was === 'neulesen') return buerohengstLesen({ ordner: p.ordner, id: p.id });
    if (was === 'keinverdacht') return verdachtWeg(p);
    if (was === 'doppelt' && p.doppelt) { st.wahl = { ...p.doppelt }; return ordnerOeffnen(p.doppelt.ordner, { behalten: true }); }
    if (was === 'verschieben') { const r = k.getBoundingClientRect(); return ordnerWahl(p, r.left, r.bottom + 4); }
    return tun(was, w);
  };
}
async function einzelnLaden(p) {
  const w = { ordner: p.ordner, id: p.id };
  try {
    const x = await api(`/api/app/post/posten?ordner=${encodeURIComponent(p.ordner)}&id=${encodeURIComponent(p.id)}`);
    if (!c || !gleich(st.wahl, w)) return;
    einzeln = x; const jetzt = postenVon(w.ordner, w.id); if (jetzt && !istUebersicht()) rechtsPosten(jetzt);
  } catch { }
}

async function tun(was, w) {
  try { const r = await post(`/api/app/post/${was}`, w); if (was === 'oeffnen' && r.art === 'ordner') c?.toast(`Kein Original da. Der ${dateiManager} zeigt den Ordner.`, 4000); }
  catch (e) { c?.toast(e.message === 'nicht gefunden' ? 'Das gibt es nicht mehr.' : e.message, 4000); laden(true); }
}
async function buerohengstLesen(w) {
  if (gz && !gz.gestartet) return c?.toast('Bürohengst liest in dieser Umgebung nicht (Demo oder Prüfung).', 4000);
  try { const r = await post('/api/app/buerohengst/lesen', w); c?.toast(w.id ? 'Bürohengst liest es neu.' : r.warteschlange ? `Bürohengst liest ${r.warteschlange} ${r.warteschlange === 1 ? 'Schriftstück' : 'Schriftstücke'}.` : 'Nichts Ungelesenes da.'); laden(true); }
  catch (e) { c?.toast(e.message, 4000); }
}
async function verdachtWeg(p) {
  try { await post('/api/app/post/verdacht', { ordner: p.ordner, id: p.id, verdacht: null }); c?.toast('Verdacht aufgehoben. Fälligkeit und Summen zählen jetzt.'); einzeln = null; await laden(true); } catch (e) { c?.toast(e.message, 4000); }
}
async function standSetzen(p, stand, meldung) {
  try { await post('/api/app/post/stand', { ordner: p.ordner, id: p.id, stand }); if (meldung) c?.toast(meldung); einzeln = null; await laden(true); }
  catch (e) { c?.toast(e.message, 4000); }
}
function ordnerWahl(p, x, y) {
  const ziele = d.ordner.filter((o) => o.id !== p.ordner).sort((a, b) => (b.korb - a.korb) || a.name.localeCompare(b.name, 'de'));
  menueAuf(x, y, ziele.map((o) => ({ text: o.name, icon: o.korb ? 'inbox' : 'folder', tun: () => verschieben(p, o.id) })));
}
async function verschieben(p, nach) {
  if (ordnerVon(nach)?.akte) return A.zuordnen(p, nach);
  try {
    const r = await post('/api/app/post/verschieben', { ordner: p.ordner, id: p.id, nach });
    c?.toast(r.gelernt ? `„${p.titel}“ liegt jetzt in „${nach}“. Bürohengst merkt sich: Post von ${r.gelernt} kommt künftig dorthin.` : `„${p.titel}“ liegt jetzt in „${nach}“.`, r.gelernt ? 6000 : undefined);
    if (!imOrdner() || st.suche) st.wahl = { ordner: r.ordner, id: r.id };
    else st.wahl = null;
    if (st.suche) treffer = (treffer ?? []).map((t) => (t.ordner === p.ordner && t.id === p.id ? { ordner: r.ordner, id: r.id } : t));
    einzeln = null; sichern(); await laden(true);
  } catch (e) { c?.toast(e.message, 4000); }
}
function ordnerOeffnen(id, { behalten = false } = {}) {
  sucheLeeren(); st.ansicht = 'ordner'; st.ordner = id; st.wahlOrdner = id;
  if (!behalten || st.wahl?.ordner !== id) st.wahl = null;
  einzeln = null; sichern(); alles();
}
function zurUebersicht() { sucheLeeren(); st.ansicht = 'alle'; einzeln = null; sichern(); alles(); }
function lesen({ titel, text = '', html = '', knoepfe = [] }) {
  document.querySelector('.ge-blatt-schleier')?.click();
  const s = document.createElement('div'), b = document.createElement('div');
  s.className = 'web-schleier ge-blatt-schleier'; b.className = 'web-blatt vl-blatt'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', titel);
  b.innerHTML = `<h2>${esc(titel)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${html}<div class="web-knoepfe">${[{ text: 'Schließen' }, ...knoepfe].map((k, i) => `<button class="kn${k.haupt ? ' haupt' : ''}" data-i="${i}">${esc(k.text)}</button>`).join('')}</div>`;
  document.body.append(s, b);
  const zu = () => { s.remove(); b.remove(); document.removeEventListener('keydown', taste, true); };
  function taste(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); zu(); } }
  document.addEventListener('keydown', taste, true);
  s.onclick = zu;
  b.querySelectorAll('[data-i]').forEach((k) => { k.onclick = async () => { const n = +k.dataset.i; if (n === 0) return zu(); try { if (await knoepfe[n - 1].tun() !== false) zu(); } catch (e) { c?.toast(e.message, 4000); } }; });
  (b.querySelector('.kn.haupt') ?? b.querySelector('.kn'))?.focus();
}
async function entwurfZeigen(p) {
  let e = einzeln && gleich(st.wahl, einzeln) ? einzeln : null;
  if (!e) try { e = await api(`/api/app/post/posten?ordner=${encodeURIComponent(p.ordner)}&id=${encodeURIComponent(p.id)}`); } catch (x) { return c?.toast(x.message, 4000); }
  const en = e.entwurf; if (!en) return c?.toast('Zu diesem Schriftstück gibt es keinen Entwurf.', 4000);
  lesen({ titel: 'Antwort-Entwurf', text: 'Bürohengst hat diese Antwort vorbereitet. Verschicken tust du selbst.',
    html: `<div class="ge-blatt-zeilen">${en.an ? `<div class="ge-zl"><span>An</span><b>${esc(en.an)}</b></div>` : ''}${en.betreff ? `<div class="ge-zl"><span>Betreff</span><b>${esc(en.betreff)}</b></div>` : ''}</div><div class="ge-blatt-text">${esc(en.text)}</div>`,
    knoepfe: [{ text: 'Text kopieren', haupt: true, tun: async () => { await navigator.clipboard.writeText(en.text); c?.toast('Text kopiert.'); } }] });
}
const HILFE = { gmail: ['https://myaccount.google.com/apppasswords', 'bei Google unter Sicherheit › App-Passwörter, Name „Bürohengst“'], icloud: ['https://account.apple.com', 'bei Apple unter Anmelden und Sicherheit › App-spezifische Passwörter'] };
function quelleZeigen(id) {
  const q = d.quellen.find((x) => x.id === id); if (!q) return;
  if (id === 'ordner') return ordnerQuelleZeigen(q);
  if (id === 'scanner') {
    if (!ordnerVon(KORB)) return c?.toast(`Den ${KORB} gibt es nicht. „Neuer Ordner“ legt ihn an.`, 4000);
    return lesen({ titel: KORB, text: `Was im ${KORB} landet, liest Bürohengst von selbst und legt es in den passenden Ordner. Stell deinen Scanner oder die Scanner-App so ein, dass sie dorthin speichert.`,
      html: `<div class="ge-blatt-zeilen"><div class="ge-zl"><span>Ordner</span><b>${esc(d.ort)}${KORB}/</b></div><div class="ge-zl"><span>Dateien</span><b>PDF, Scans, Fotos (JPG, PNG, HEIC), Mails (.eml), Word, Text</b></div><div class="ge-zl"><span>Gerade drin</span><b>${zahl(ordnerVon(KORB).zahl, 'Datei', 'Dateien')}</b></div></div>`,
      knoepfe: [{ text: `Im ${dateiManager} zeigen`, haupt: true, tun: () => tun('finder', { ordner: KORB }) }] });
  }
  if (q.verbunden) {
    const zuletzt = q.zuletzt ? `${wannText(q.zuletzt.slice(0, 10), d.heute)} ${new Date(q.zuletzt).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' })}` : 'noch nicht';
    return lesen({ titel: q.name, text: `Bürohengst holt neue Mails aus ${q.name} und legt sie in den Eingangskorb. Er liest nur: In ${q.name} wird nichts verschickt, gelöscht, verschoben oder als gelesen markiert.`,
      html: `<div class="ge-blatt-zeilen"><div class="ge-zl"><span>Konto</span><b>${esc(q.adresse ?? '')}</b></div><div class="ge-zl"><span>Ordner</span><b>${esc((q.ordner ?? []).join(', ') || 'INBOX')}</b></div>
        <div class="ge-zl"><span>Abholen</span><b>${q.abholen === 'knopf' ? 'nur auf Knopfdruck' : 'alle 10 Minuten'}</b></div><div class="ge-zl"><span>Zuletzt geholt</span><b>${esc(q.holt ? 'holt gerade' : zuletzt)}</b></div></div>
        ${q.fehler ? `<div class="ge-q-fehler">${esc(q.fehler)}</div>` : ''}`,
      knoepfe: [{ text: 'Jetzt holen', haupt: true, tun: async () => { const r = await post('/api/app/quellen/holen', { art: id }); c?.toast(r.laeuft ? 'Holt schon.' : r.neu ? `${r.neu} neue ${r.neu === 1 ? 'Mail' : 'Mails'}. Bürohengst liest sie.` : 'Keine neuen Mails.'); laden(true); } },
        { text: 'Trennen', tun: async () => { await post('/api/app/quellen/trennen', { art: id }); c?.toast(`${q.name} ist getrennt. Das App-Passwort ist aus dem Schlüsselbund.`); laden(true); } }] });
  }
  const [url, wo] = HILFE[id] ?? ['', ''];
  let ordner = ['INBOX'];
  const werte = () => { const b = document.querySelector('.web-blatt'); return { art: id, adresse: b.querySelector('#q-adresse').value.trim(), passwort: b.querySelector('#q-passwort').value, ordner, abholen: b.querySelector('#q-abholen .on')?.dataset.a ?? 'auto' }; };
  const zeigeFehler = (t) => { const f = document.querySelector('.web-blatt .ge-q-fehler'); if (f) { f.textContent = t; f.hidden = !t; } };
  lesen({ titel: `${q.name} verbinden`, text: `Bürohengst holt neue Mails aus ${q.name} und legt sie in den Eingangskorb. Er liest nur: In ${q.name} wird nichts verschickt, gelöscht oder verschoben.`,
    html: `<ol class="ge-schritte"><li><b>Bestätigung in zwei Schritten</b> muss bei ${id === 'gmail' ? 'Google' : 'Apple'} an sein (nötig für ein App-Passwort).</li>
        <li><b>App-Passwort anlegen</b> ${esc(wo)}. <a href="${url}" target="_blank" rel="noopener">Seite öffnen ↗</a></li>
        <li><b>Hier eintragen.</b> Das Passwort geht in den Schlüsselbund dieses Mac, nicht in eine Datei. Kein Agent bekommt es zu sehen.</li></ol>
      <div class="ge-q-form"><label>${id === 'gmail' ? 'Gmail-Adresse' : 'Apple-ID'}</label><input class="web-ein" id="q-adresse" type="email" autocomplete="off" spellcheck="false" placeholder="z. B. vorname.nachname">
        <label>App-Passwort</label><input class="web-ein" id="q-passwort" type="password" autocomplete="off" placeholder="xxxx xxxx xxxx xxxx">
        <label>Ordner lesen</label><div id="q-ordner" class="ge-q-chips"><span class="on" data-o="INBOX">Posteingang</span><small>Weitere nach „Verbindung prüfen“</small></div>
        <label>Abholen</label><div id="q-abholen" class="seg ge-q-seg"><b data-a="auto" class="on">alle 10 Minuten</b><b data-a="knopf">nur auf Knopfdruck</b></div></div>
      <div class="ge-q-nur">${sym('check')}<span><b>Nur lesen.</b> Bürohengst öffnet ${q.name} ohne Schreibrecht. Anhänge werden nie ausgeführt, Links in Mails öffnet er nicht. Beim ersten Mal holt er die Mails der letzten 14 Tage.</span></div>
      <div class="ge-q-fehler" hidden></div>`,
    knoepfe: [{ text: 'Verbindung prüfen', tun: async () => {
      zeigeFehler('');
      try {
        const r = await post('/api/app/quellen/pruefen', werte()), feld = document.querySelector('.web-blatt #q-ordner');
        const namen = r.ordner.filter((o) => !/^\[Gmail\]\/(Alle Nachrichten|All Mail|Spam|Papierkorb|Trash|Gesendet|Sent Mail|Entwürfe|Drafts)$/i.test(o)).slice(0, 24);
        if (feld) feld.innerHTML = namen.map((o) => `<span class="${ordner.includes(o) ? 'on' : ''}" data-o="${esc(o)}">${esc(o === 'INBOX' ? 'Posteingang' : o)}</span>`).join('');
        c?.toast('Verbindung klappt. Wähle die Ordner, dann „Verbinden“.');
      } catch (e) { zeigeFehler(e.message); }
      return false;
    } }, { text: 'Verbinden', haupt: true, tun: async () => {
      zeigeFehler('');
      try { const r = await post('/api/app/quellen/verbinden', werte()); c?.toast(`${q.name} ist verbunden (${r.ordner.length} ${r.ordner.length === 1 ? 'Ordner' : 'Ordner'}). Bürohengst holt die Mails gleich.`, 5000); laden(true); }
      catch (e) { zeigeFehler(e.message); return false; }
    } }] });
  const b = document.querySelector('.web-blatt'); if (!b) return;
  b.querySelector('#q-ordner')?.addEventListener('click', (e) => { const x = e.target.closest('[data-o]'); if (!x) return; const o = x.dataset.o; ordner = ordner.includes(o) ? ordner.filter((y) => y !== o) : [...ordner, o]; x.classList.toggle('on', ordner.includes(o)); });
  b.querySelector('#q-abholen')?.addEventListener('click', (e) => { const x = e.target.closest('[data-a]'); if (!x) return; b.querySelectorAll('#q-abholen b').forEach((y) => y.classList.toggle('on', y === x)); });
  b.querySelector('#q-adresse')?.focus();
}
async function kalenderAbonnieren() {
  try { await post('/api/app/post/kalender-abonnieren', {}); c?.toast('Der Kalender öffnet sich und fragt, ob du abonnieren willst. Fristen mit Erinnerung am Vortag um 9 Uhr, Termine mit Uhrzeit.', 7000); }
  catch (e) { c?.toast(e.message, 6000); }
}
function ordnerQuelleZeigen(q) {
  if (q.verbunden) {
    const zuletzt = q.zuletzt ? `${wannText(q.zuletzt.slice(0, 10), d.heute)} ${new Date(q.zuletzt).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' })}` : 'noch nicht';
    return lesen({ titel: 'Ordner', text: 'Bürohengst sieht jede Minute in diesen Ordner und kopiert neue Dateien in den Eingangskorb. Der Ordner selbst bleibt unberührt: Er löscht, verschiebt und ändert dort nichts.',
      html: `<div class="ge-blatt-zeilen"><div class="ge-zl"><span>Ordner</span><b>${esc(q.adresse ?? '')}</b></div><div class="ge-zl"><span>Zuletzt nachgesehen</span><b>${esc(q.holt ? 'sieht gerade nach' : zuletzt)}</b></div>
        <div class="ge-zl"><span>Kopiert</span><b>${zahl(q.geholt ?? 0, 'Datei', 'Dateien')}</b></div></div>${q.fehler ? `<div class="ge-q-fehler">${esc(q.fehler)}</div>` : ''}`,
      knoepfe: [{ text: 'Jetzt nachsehen', haupt: true, tun: async () => { const r = await post('/api/app/quellen/holen', { art: 'ordner' }); c?.toast(r.laeuft ? 'Sieht schon nach.' : r.neu ? `${zahl(r.neu, 'neue Datei', 'neue Dateien')}. Bürohengst liest sie.` : 'Nichts Neues.'); laden(true); } },
        { text: 'Trennen', tun: async () => { await post('/api/app/quellen/trennen', { art: 'ordner' }); c?.toast('Der Ordner ist getrennt. Im Ordner und im Eingangskorb bleibt alles, wie es ist.'); laden(true); } }] });
  }
  const werte = () => ({ art: 'ordner', pfad: document.querySelector('.web-blatt #q-pfad')?.value.trim() ?? '' });
  const zeigeFehler = (t) => { const f = document.querySelector('.web-blatt .ge-q-fehler'); if (f) { f.textContent = t; f.hidden = !t; } };
  lesen({ titel: 'Ordner verbinden', text: 'Bürohengst sieht jede Minute in einen Ordner, in den zum Beispiel deine Scanner-App speichert, und kopiert neue Dateien in den Eingangskorb.',
    html: `<div class="ge-q-form"><label>Pfad des Ordners</label><input class="web-ein" id="q-pfad" type="text" autocomplete="off" spellcheck="false" placeholder="~/Library/Mobile Documents/com~apple~CloudDocs/Scanner"></div>
      <div class="ge-q-nur">${sym('check')}<span><b>Nur kopieren.</b> Im Ordner wird nichts gelöscht, verschoben oder geändert. Es zählen Dateien direkt im Ordner, die in den letzten 14 Tagen entstanden sind; ältere bleiben, wo sie sind. Programme und Skripte nimmt Bürohengst nie an.</span></div>
      <div class="ge-q-fehler" hidden></div>`,
    knoepfe: [{ text: 'Ordner prüfen', tun: async () => {
      zeigeFehler('');
      try { const r = await post('/api/app/quellen/pruefen', werte()); c?.toast(`Ordner gefunden: ${zahl(r.dateien, 'Datei', 'Dateien')}, die Bürohengst lesen kann.`, 5000); } catch (e) { zeigeFehler(e.message); }
      return false;
    } }, { text: 'Verbinden', haupt: true, tun: async () => {
      zeigeFehler('');
      try { await post('/api/app/quellen/verbinden', werte()); c?.toast('Der Ordner ist verbunden. Bürohengst sieht gleich nach.', 5000); laden(true); }
      catch (e) { zeigeFehler(e.message); return false; }
    } }] });
  document.querySelector('.web-blatt #q-pfad')?.focus();
}
function hinzufuegen() {
  const ziel = imOrdner() ? st.ordner : KORB; if (!ordnerVon(ziel)) return c?.toast(`Den Ordner „${ziel}“ gibt es nicht.`, 4000);
  const ein = document.createElement('input'); ein.type = 'file'; ein.multiple = true; ein.accept = ANNEHMEN; ein.hidden = true;
  ein.onchange = () => { const f = [...(ein.files ?? [])]; ein.remove(); if (f.length) hochladen(f, ziel); };
  document.body.append(ein); ein.click();
}
async function hochladen(dateien, ordner) {
  let ok = 0, letzte = null;
  for (const f of dateien) {
    try {
      const r = await fetch(`/api/app/post/hinzufuegen?ordner=${encodeURIComponent(ordner)}&name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f, headers: { 'Content-Type': 'application/octet-stream' } });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.fehler ?? `HTTP ${r.status}`); ok++; letzte = j.id;
    } catch (e) { c?.toast(`„${f.name}“: ${e.message}`, 5000); }
  }
  if (ok) { c?.toast(ok === 1 ? `„${letzte}“ liegt jetzt in „${ordner}“.` : `${ok} Dateien liegen jetzt in „${ordner}“.`); await laden(true); }
}
function neuerOrdner() {
  blattAuf({ titel: 'Neuer Ordner', text: `Er liegt in der Ablage wie jeder Ordner im ${dateiManager}.`, knopf: 'Anlegen',
    felder: [{ id: 'name', name: 'Name', platzhalter: 'Zum Beispiel: Steuer 2026' }],
    tun: async (w) => { const r = await post('/api/app/post/ordner', { name: w.name }); if (!c) return; st.wahlOrdner = r.id; sichern(); await laden(true); c.toast(`„${r.id}“ ist angelegt.`); } });
}
function zielBeimZiehen(e) {
  const k = e.target.closest?.('.ge-oc[data-o], .ge-lz[data-o]:not([data-id])');
  return k?.dataset.o ?? (imOrdner() ? st.ordner : ordnerVon(KORB) ? KORB : null);
}
function ziehen() {
  let alt = null;
  const zeig = (k) => { if (alt && alt !== k) alt.classList.remove('zieht'); alt = k; k?.classList.add('zieht'); };
  c.mitte.ondragover = (e) => { if (!d?.eingerichtet || !e.dataTransfer?.types?.includes('Files')) return; e.preventDefault(); zeig(e.target.closest?.('.ge-oc, .ge-lz:not([data-id])') ?? null); };
  c.mitte.ondragleave = (e) => { if (!c.mitte.contains(e.relatedTarget)) zeig(null); };
  c.mitte.ondrop = (e) => { const f = [...(e.dataTransfer?.files ?? [])]; zeig(null); if (!f.length) return; e.preventDefault(); const z = zielBeimZiehen(e); if (z) hochladen(f, z); else c?.toast('Erst die üblichen Ordner anlegen.', 4000); };
}

function kopfAnpassen() {
  const s = document.getElementById('p-dar'), h = document.getElementById('p-haupt'); if (!s || !h) return;
  if (st.suche) { s.hidden = true; h.innerHTML = `${sym('x')}Suche beenden`; h.title = 'Die Suche leeren und zur Übersicht (Esc)'; return; }
  if (A.zeigt()) return A.kopf(s, h);
  if (inTabelle()) {
    const f = st.tabelle === 'rechnungen' ? [['offen', 'Offen'], ['alle', 'Alle']] : st.tabelle === 'fristen' ? [['kommend', 'Kommend'], ['alle', 'Alle']] : null;
    s.innerHTML = f ? f.map(([a, n]) => `<b data-a="${a}" class="${st.tFilter[st.tabelle] === a ? 'on' : ''}">${n}</b>`).join('') : ''; s.hidden = !f;
    h.innerHTML = `${sym('external-link')}Tabelle öffnen`; h.title = 'Tabellen.xlsx in der Ablage frisch schreiben und mit Excel oder Numbers öffnen'; return;
  }
  const ue = istUebersicht(), [a, b] = ue ? ['karten', 'liste'] : ['blaetter', 'liste'], jetzt = ue ? st.darE : st.darF;
  s.innerHTML = `<b data-a="${a}" class="${jetzt === a ? 'on' : ''}">${ue ? 'Karten' : 'Blätter'}</b><b data-a="${b}" class="${jetzt === b ? 'on' : ''}">Liste</b>`;
  s.hidden = !d?.eingerichtet;
  const rein = imOrdner();
  h.innerHTML = rein ? `${sym('plus')}Hinzufügen` : `${sym('folder')}Neuer Ordner`; h.title = rein ? `Dateien in „${st.ordner}“ legen (oder aus dem ${dateiManager} hineinziehen)` : 'Neuer Ordner in der Ablage';
}
function sucheLeeren() { st.suche = ''; treffer = null; sucheLeer(); const f = document.getElementById('p-suche'); if (f) f.value = ''; }
async function suchen() {
  const q = st.suche.trim(); if (!q) { treffer = null; sucheLeer(); return alles(); }
  return sucheAnfragen(q);
}

function alles() { if (!c || !d) return; links(); mitte(); rechts(); kopfAnpassen(); }
const bildFehler = (e) => { if (e.target.matches?.('img.ge-echt')) e.target.outerHTML = `<div class="ge-ohne">${sym('file-text')}</div>`; };
async function laden(immer = false) {
  let x; try { x = await api('/api/app/post'); } catch (e) { if (c && immer) c.mitte.innerHTML = `<div class="fehlerbox"><b>Post nicht lesbar</b>${esc(e.message)}</div>`; return; }
  const [g, z, t, ak] = await Promise.all([api('/api/app/buerohengst').catch(() => null), api('/api/app/tabellen/zahlen').catch(() => null), inTabelle() ? api(`/api/app/tabellen?art=${encodeURIComponent(st.tabelle)}`).catch(() => null) : null, A.laden()]);
  if (!c) return;
  const gs = g && { selbst: g.selbst, laeuft: g.laeuft, aktuell: g.aktuell, w: g.warteschlange, letzte: g.letzte, fehler: g.fehler, geladen: g.modell?.geladen, heute: g.heute?.zahl };
  gz = g; tz = z; if (t) tab = t;
  const s = JSON.stringify([x, gs, z, t, ak]); if (!immer && s === sig) return;
  const vorher = st.wahl && d && postenVon(st.wahl.ordner, st.wahl.id);
  sig = s; d = x;
  if (st.ansicht === 'ordner' && !ordnerVon(st.ordner)) st.ansicht = 'alle';
  if (st.ansicht === 'korb') { st.ansicht = 'ordner'; st.ordner = KORB; }
  A.pruefen();
  const jetzt = st.wahl && postenVon(st.wahl.ordner, st.wahl.id);
  if (JSON.stringify(vorher) !== JSON.stringify(jetzt)) einzeln = null;
  if (st.suche && !immer) return suchen();
  alles();
}

export default {
  id: 'post', layout: { links: true, rechts: true },
  async aktivieren(k) {
    c = k; sig = ''; einzeln = null; document.body.dataset.privat = 'post';
    c.mitte.onclick = mitteKlick; c.mitte.ondblclick = mitteDoppel; c.mitte.oncontextmenu = mitteMenue;
    c.links.onclick = linksKlick; c.links.oncontextmenu = linksMenue;
    for (const f of [c.mitte, c.rechts]) f.addEventListener('error', bildFehler, true);
    ziehen(); document.addEventListener('keydown', taste); sucheStart(SK);
    await laden(true); if (inTabelle()) tabelleLaden();
    const naechste = () => { takt = setTimeout(async () => { if (!document.hidden) await laden(); if (c) naechste(); }, gz?.laeuft ? 1500 : 5000); };
    naechste();
  },
  deaktivieren() {
    sucheStop(); clearTimeout(takt); takt = null; clearTimeout(suchUhr); clearTimeout(gesehenUhr); document.removeEventListener('keydown', taste); delete document.body.dataset.privat;
    for (const f of [c.mitte, c.rechts]) f.removeEventListener('error', bildFehler, true);
    c.mitte.ondblclick = c.mitte.oncontextmenu = c.mitte.ondragover = c.mitte.ondragleave = c.mitte.ondrop = null; c.links.oncontextmenu = null; c.rechts.onclick = null;
    document.querySelector('.ge-blatt-schleier')?.click(); c = null;
  },
  kopf({ links: l, rechts: r }) {
    const name = l.querySelector('.titelz'); if (name && document.title) name.textContent = document.title;
    l.insertAdjacentHTML('beforeend', `<label class="suche">${sym('search')}<input id="p-suche" placeholder="Post durchsuchen" autocomplete="off" spellcheck="false"></label>`);
    r.insertAdjacentHTML('afterbegin', '<div class="seg" id="p-dar"></div>');
    r.insertAdjacentHTML('beforeend', '<button class="kn haupt" id="p-haupt"></button>');
    const f = l.querySelector('#p-suche'); f.value = st.suche;
    f.oninput = () => { st.suche = f.value; clearTimeout(suchUhr); suchUhr = setTimeout(suchen, 200); };
    f.onkeydown = (e) => { if (e.key === 'Escape') { sucheLeeren(); alles(); } e.stopPropagation(); };
    r.querySelector('#p-dar').onclick = (e) => { const b = e.target.closest('b'); if (!b) return; if (A.zeigt()) return A.dar(b.dataset.a); if (inTabelle()) st.tFilter[st.tabelle] = b.dataset.a; else if (istUebersicht()) st.darE = b.dataset.a; else st.darF = b.dataset.a; sichern(); mitte(); rechts(); kopfAnpassen(); };
    r.querySelector('#p-haupt').onclick = () => (st.suche ? (sucheLeeren(), alles()) : A.zeigt() ? A.neueAkte() : inTabelle() ? tabellenDatei() : imOrdner() ? hinzufuegen() : neuerOrdner());
    kopfAnpassen();
  },
};
function taste(e) {
  if (!c || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable="true"], .agk') || document.querySelector('.web-blatt, .km') || (A.zeigt() && e.key !== 'Escape')) return;
  if (e.key === 'Escape' && !istUebersicht()) { e.preventDefault(); zurUebersicht(); }
  else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && inTabelle()) {
    const L = tabZeilen(), i = L.findIndex((z) => gleich(st.wahl, z)), n = L[Math.max(0, Math.min(L.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (!n) return;
    e.preventDefault(); st.wahl = { ordner: n.ordner, id: n.id }; sichern(); markieren(); rechts(); c.mitte.querySelector('.ge-tz.on')?.scrollIntoView({ block: 'nearest' });
  }
  else if (['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key) && !inTabelle()) {
    const ue = istUebersicht(), L = ue ? karten() : blaetter(); if (!L.length) return;
    const k = [...c.mitte.querySelectorAll(ue ? '.ge-oc:not(.ge-ak-karte), .ge-lz' : '.ge-bk, .ge-lz')], reihe = k.length ? Math.max(1, k.filter((x) => x.offsetTop === k[0].offsetTop).length) : 1;
    const i = L.findIndex((x) => (ue ? x.id === st.wahlOrdner : gleich(st.wahl, x))), schritt = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : (e.key === 'ArrowDown' ? 1 : -1) * reihe;
    const n = L[Math.max(0, Math.min(L.length - 1, (i < 0 ? 0 : i + schritt)))];
    e.preventDefault(); if (ue) st.wahlOrdner = n.id; else st.wahl = { ordner: n.ordner, id: n.id };
    sichern(); markieren(); rechts(); c.mitte.querySelector('.ge-oc.on, .ge-bk.on, .ge-lz.on, .ge-sz.on')?.scrollIntoView({ block: 'nearest' });
  }
  else if (e.key === 'Enter') {
    if (istUebersicht() && st.wahlOrdner) { e.preventDefault(); ordnerOeffnen(st.wahlOrdner); }
    else if (!istUebersicht() && st.wahl) { e.preventDefault(); tun('oeffnen', st.wahl); }
  }
}
