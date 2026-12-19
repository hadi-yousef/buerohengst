import { api, post, esc, dateiManager } from '../gemeinsam.js';
import { menueAuf } from '../kontextmenue.js';
import { blattAuf } from '../blatt.js';
import { bisText, datumKurz, dringlich, euro, tagKurz, wannText } from '../post-zeit.js';

export const FARBE = { blau: '#0a84ff', lila: '#8e5cf7', orange: '#ff9f0a', gruen: '#30b158', gelb: '#e6b800', grau: '#8e8e93' };
const QUELLE = { brief: 'Brief', scan: 'Scan', mail: 'Mail', hand: 'Text', datei: 'Datei' }, KONTO = { gmail: 'Gmail', icloud: 'iCloud-Mail' };
const ART = { rechnung: 'Rechnung', behoerde: 'Behörde', versicherung: 'Versicherung', bank: 'Bank', vertrag: 'Vertrag', termin: 'Termin', arbeit: 'Arbeit', bestellung: 'Bestellung', privat: 'Privat', werbung: 'Werbung', betrug: 'Betrug?', sonstiges: 'Sonstiges' };
const SCHRITT = { frist: 'Frist', zahlung: 'Zahlung', termin: 'Termin' };
const zahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
const geldCent = (c) => euro(c / 100);
const schrittText = (n) => (String(n.posten.titel ?? '').toLowerCase().includes(String(n.was ?? '').toLowerCase()) ? n.posten.titel : `${n.was} · ${n.posten.titel}`);

export function aktenBereich(h) {
  let A = null;
  const st = h.st;
  if (!st.akteFilter) st.akteFilter = 'alles';
  const akteVon = (n) => A?.akten.find((a) => a.name === n);
  const zeigt = () => !st.suche && (st.ansicht === 'akte' || st.ansicht === 'vorschlaege');
  const vorschlagZahl = () => (A ? A.vorschlaege.length + A.neu.length : 0);
  const heute = () => A?.heute ?? h.d?.heute;
  const toast = (t, ms) => h.c?.toast(t, ms);
  const quelleText = (x) => [x.konto ? KONTO[x.konto] ?? x.konto : QUELLE[x.quelle]].filter(Boolean).join('');
  const punkt = (a) => `<i class="ge-ak-punkt" style="--c:${FARBE[a.farbe] ?? FARBE.blau}"></i>`;

  async function laden() { try { A = await api('/api/app/post/akten'); } catch { A = A ?? { heute: null, akten: [], vorschlaege: [], neu: [] }; } return A; }
  function pruefen() { if (st.ansicht === 'akte' && !akteVon(st.akte)) st.ansicht = A?.akten.length ? 'akte' : 'alle', st.akte = A?.akten[0]?.name ?? null; }

  function links() {
    if (!A || (!A.akten.length && !vorschlagZahl())) return '';
    return `<div class="bh">Akten</div>${A.akten.map((a) => `<button class="li ge-ak-li${!st.suche && st.ansicht === 'akte' && st.akte === a.name ? ' on' : ''}" data-akte="${esc(a.name)}" title="${esc(a.name)}">${h.sym('folder')}<span>${esc(a.name)}</span>${punkt(a)}<span class="n">${a.zahl}</span></button>`).join('')}
      ${vorschlagZahl() ? `<button class="li ge-ak-li${!st.suche && st.ansicht === 'vorschlaege' ? ' on' : ''}" data-akv>${h.sym('sparkles')}<span>Vorschläge</span><span class="n o">${vorschlagZahl()}</span></button>` : ''}`;
  }

  function karte(a, on) {
    const n = a.naechster, ton = n ? dringlich(n.tage) : '';
    return `<button class="ge-oc ge-ak-karte${on ? ' on' : ''}" data-akte="${esc(a.name)}"><span class="lasche"><b class="ge-ak-lasche">${punkt(a)}AKTE</b></span><div class="ruecken"><div class="vorne">
      <div class="kopfz"><b>${esc(a.name)}</b><span>${a.zahl} Stück</span></div>
      <div class="ge-ak-blatt">${esc(n ? schrittText(n) : a.beschreibung ?? 'Nichts offen')}</div>
      <div class="fuss ${ton || 'leise'}">${n ? `${esc(tagKurz(n.datum, heute()))} · ${esc(bisText(n.tage))}` : esc(a.seit ? `seit ${datumKurz(a.seit, heute())}` : 'leer')}</div></div></div></button>`;
  }
  function reihe(wahl) {
    const L = A.akten.slice(0, st.akteAlle ? 60 : 4);
    return `<div class="ge-ak-reihe">${L.map((a) => karte(a, a.name === wahl)).join('')}</div>`;
  }
  function karten() {
    if (!A || (!A.akten.length && !vorschlagZahl())) return '';
    const v = vorschlagZahl();
    return `<div class="ge-ak-kopf">${h.sym('folder')}<b>Akten</b><span>${zahl(A.akten.length, 'Akte', 'Akten')} · nach nächstem Schritt</span>${v ? `<button class="ge-ak-link o" data-akv>${h.sym('sparkles')}${zahl(v, 'Vorschlag', 'Vorschläge')}</button>` : ''}<button class="ge-ak-link" data-akneu>Neue Akte</button></div>
      ${A.akten.length ? reihe(null) : ''}${A.akten.length > 4 ? `<button class="ge-alle" data-akalle>${st.akteAlle ? 'Weniger anzeigen' : `Alle ${A.akten.length} Akten anzeigen`}</button>` : ''}`;
  }

  function vorschlag(v, mitAkte = true) {
    const gr = v.gruende.map((g) => `${esc(g.text)} <mark title="${esc(g.stelle ?? '')}">${esc(g.fund)}</mark>`).join(' und ');
    return `<div class="ge-ak-e ge-ak-vor" data-vo="${esc(v.ordner)}" data-vid="${esc(v.id)}" data-vakte="${esc(v.akte)}"><i class="ge-ak-k"></i>${h.mini(v)}<div class="ge-ak-vt">
      <div class="ge-ak-frage"><b>${esc(v.titel)}</b> · ${esc(v.absender ?? '')} · ${esc(wannText(v.eingang, heute()))}${quelleText(v) ? ` über ${esc(quelleText(v))}` : ''} <span class="ge-ak-wo">liegt in „${esc(v.ordner)}“</span></div>
      <div class="ge-ak-frage">Bürohengst fragt: <b>Gehört das zur Akte „${esc(v.akte)}“?</b></div>
      <div class="ge-ak-grund">${h.sym('info')}<span>Grund: ${gr}</span></div>
      ${v.gruende.filter((g) => g.stelle).slice(0, 1).map((g) => `<div class="ge-ak-stelle">„${esc(g.stelle)}“</div>`).join('')}
      <div class="ge-ak-knoepfe"><button class="kn haupt" data-ja>Ja, in die Akte</button><button class="kn" data-andere>Andere Akte …</button><button class="kn" data-nein>Nein, nur ablegen</button><small>erst nach deinem Ja · Rückweg im Protokoll</small></div></div></div>`;
  }
  function neuVorschlag(n) {
    return `<div class="ge-ak-e ge-ak-vor" data-nnum="${esc(n.nummer)}"><i class="ge-ak-k"></i><span class="ge-ak-sym">${h.sym('folder')}</span><div class="ge-ak-vt">
      <div class="ge-ak-frage">Bürohengst fragt: <b>Neue Akte „${esc(n.name)}“ anlegen?</b></div>
      <div class="ge-ak-grund">${h.sym('info')}<span>Grund: ${esc(n.gruende[0].text)} <mark title="${esc(n.gruende[0].stelle ?? '')}">${esc(n.nummer)}</mark></span></div>
      <div class="ge-ak-liste-klein">${n.posten.map((p) => `<span>${esc(p.titel)} <small>${esc(p.ordner)} · ${esc(datumKurz(p.eingang.slice(0, 10), heute()))}</small></span>`).join('')}</div>
      <div class="ge-ak-knoepfe"><button class="kn haupt" data-nja>Akte anlegen und hineinlegen</button><button class="kn" data-nnein>Keine Akte</button><small>erst nach deinem Ja · Rückweg im Protokoll</small></div></div></div>`;
  }

  function eintrag(p) {
    const tags = [];
    if (p.verdacht) tags.push(['r', 'Verdacht · zählt nicht']);
    for (const b of p.betraege.slice(0, 1)) tags.push(['b', `${euro(b.betrag, b.waehrung)} ${b.was}`]);
    const f = p.fristen.find((x) => x.tage >= 0); if (f && !['erledigt', 'abgelegt'].includes(p.stand)) tags.push([dringlich(f.tage) || 'n', `${f.was} bis ${tagKurz(f.datum, heute())}`]);
    if (!tags.length && ['erledigt', 'abgelegt'].includes(p.stand)) tags.push(['g', p.stand]);
    const on = h.st.wahl && h.st.wahl.ordner === p.ordner && h.st.wahl.id === p.id;
    return `<button class="ge-ak-e${on ? ' on' : ''}" data-o="${esc(p.ordner)}" data-id="${esc(p.id)}"><i class="ge-ak-k"></i>${h.mini(p)}<div class="ge-ak-et"><b>${esc(p.titel)}</b><small><span class="ge-ak-dat">${esc(datumKurz(p.eingang.slice(0, 10), heute()))}</span>${esc([p.absender, quelleText(p)].filter(Boolean).join(' · '))}${p.akte_von ? ` · kam aus „${esc(p.akte_von)}“` : ''}</small></div>
      <div class="ge-ak-tags">${tags.map(([t, x]) => `<span class="ge-tag ${t}">${esc(x)}</span>`).join('')}</div></button>`;
  }
  function mitte() {
    const c = h.c;
    if (st.ansicht === 'vorschlaege') {
      const L = [...A.neu.map(neuVorschlag), ...A.vorschlaege.map((v) => vorschlag(v))];
      c.mitte.innerHTML = `<div class="ge-pfad"><button class="zurueck" id="p-zurueck" title="Alle Ordner (Esc)">${h.sym('folder')}Ordner</button>${h.sym('chevron-right')}<b>Vorschläge für Akten</b><span>${zahl(L.length, 'Vorschlag', 'Vorschläge')} · Bürohengst legt nichts ohne dein Ja in eine Akte</span></div>
        <div class="ge-rolle"><div class="ge-ak">${A.akten.length ? reihe(null) : ''}<div class="ge-ak-zs"><div class="ge-ak-liste">${L.join('') || `<div class="ge-leer">${h.sym('sparkles')}<b>Keine Vorschläge</b><p>Bürohengst fragt, sobald neue Post zu einer Akte passt.</p></div>`}</div></div></div></div>`;
    } else {
      const a = akteVon(st.akte); if (!a) { c.mitte.innerHTML = ''; return; }
      const V = A.vorschlaege.filter((v) => v.akte === a.name), n = a.naechster;
      let L = a.posten;
      if (st.akteFilter === 'fristen') L = L.filter((p) => p.fristen.length);
      if (st.akteFilter === 'betraege') L = L.filter((p) => p.betraege.length);
      const schritt = n ? `<div class="ge-ak-e ge-ak-schritt"><i class="ge-ak-k"></i><span class="ge-ak-sym">${h.sym('arrow-right')}</span><div class="ge-ak-et"><b>Nächster Schritt: ${esc(schrittText(n))}</b><small>${n.art === 'termin' ? 'am' : 'bis'} ${esc(tagKurz(n.datum, heute()))} · ${esc(bisText(n.tage))}${n.entwurf ? ' · Entwurf liegt bereit' : ''}</small></div>
        <div class="ge-ak-tags">${n.entwurf ? `<button class="kn haupt" data-entwurf="${esc(n.posten.ordner)}|${esc(n.posten.id)}">Entwurf ansehen</button>` : `<button class="kn" data-zeigen="${esc(n.posten.ordner)}|${esc(n.posten.id)}">Ansehen</button>`}</div></div>` : '';
      const seg = [['alles', 'Alles'], ['fristen', 'Nur Fristen'], ['betraege', 'Nur Beträge']].map(([k, t]) => `<b data-akf="${k}" class="${st.akteFilter === k ? 'on' : ''}">${t}</b>`).join('');
      c.mitte.innerHTML = `<div class="ge-pfad"><button class="zurueck" id="p-zurueck" title="Alle Ordner (Esc)">${h.sym('folder')}Ordner</button>${h.sym('chevron-right')}<b>Akten</b><span>${zahl(A.akten.length, 'Akte', 'Akten')} · nach nächstem Schritt</span></div>
        <div class="ge-rolle"><div class="ge-ak">${reihe(a.name)}${A.akten.length > 4 ? `<button class="ge-alle" data-akalle>${st.akteAlle ? 'Weniger anzeigen' : `Alle ${A.akten.length} Akten anzeigen`}</button>` : ''}
          <div class="ge-ak-zs"><div class="ge-ak-zkopf"><b>${esc(a.name)}</b><span>Zeitstrahl · ${zahl(a.zahl, 'Schriftstück', 'Schriftstücke')} · neueste oben</span><div class="seg ge-ak-seg">${seg}</div></div>
            <div class="ge-ak-liste">${schritt}${V.map((v) => vorschlag(v)).join('')}${L.map(eintrag).join('') || `<div class="ge-ak-leer">${a.zahl ? 'Nichts in dieser Auswahl.' : 'Die Akte ist noch leer. Bürohengst schlägt vor, was dazu passt.'}</div>`}</div></div></div></div>`;
    }
    c.mitte.querySelector('#p-zurueck').onclick = h.zurUebersicht;
  }

  function rechts() {
    const c = h.c;
    const a = st.ansicht === 'akte' ? akteVon(st.akte) : null;
    if (!a) {
      c.rechts.innerHTML = `<div class="ge-ins"><div class="ge-ins-kopf">${h.ordnerBild(2, 100)}<h3>Vorschläge</h3><p>Bürohengst vergleicht im Code: gleiche Geschäftszahl, Aktenzeichen, Rechnungs-, Vertrags- oder Steuernummer, gleicher Absender, Schlagwörter der Akte.</p></div>
        <div class="kasten">Sie legt nie selbst etwas in eine Akte. Erst dein Ja legt das Schriftstück hinein, mit Protokoll und Rückweg. Aus dem Legen in eine Akte lernt sie keine Regel für den Absender.</div></div>`;
      return;
    }
    const n = a.naechster, s = a.summe;
    const fr = a.fristen.slice(0, st.akteFristenAlle ? 50 : 4).map((f) => `<div class="ge-ak-z"><span class="w">${esc(tagKurz(f.datum, heute()))}</span><span title="${esc(f.posten.titel)}">${esc(f.was)}</span>${dringlich(f.tage) ? `<span class="ge-tag ${dringlich(f.tage)}">${esc(bisText(f.tage))}</span>` : `<span class="ge-ak-rolle">${esc(bisText(f.tage))}</span>`}</div>`).join('');
    const le = a.beteiligte.map((b) => `<div class="ge-ak-z leute">${h.sym('user')}<span>${esc(b.name)}</span><span class="ge-ak-rolle">${esc(b.artName ?? '')}${b.zahl > 1 ? ` · ${b.zahl}` : ''}</span></div>`).join('');
    const ge = a.betraege.map((b) => `<div class="ge-ak-z geld"><span title="${esc(b.posten.titel)}">${esc(b.was)}</span><span class="ge-tag ${b.offen ? 'b' : b.art === 'bezahlt' ? 'g' : 'n'}">${b.offen ? 'offen' : b.art === 'betrag' ? 'Angebot' : esc(b.art)}</span><span class="re">${esc(euro(b.betrag, b.waehrung))}</span></div>`).join('');
    c.rechts.innerHTML = `<div class="ge-ins ge-ak-r">
      <div class="ge-ak-steck">${h.ordnerBild(Math.min(3, a.zahl), 84)}<div><h3>${punkt(a)}${esc(a.name)}</h3><div class="mt">Akte · ${zahl(a.zahl, 'Schriftstück', 'Schriftstücke')}${a.seit ? ` · seit ${esc(datumKurz(a.seit, heute()))}` : ''}</div><div class="mt">Liegt als Ordner in der Ablage</div></div></div>
      ${n ? `<div class="ge-ak-ns"><span>Nächster Schritt</span><b>${esc(schrittText(n))}</b><small>${n.art === 'termin' ? 'am' : 'bis'} ${esc(tagKurz(n.datum, heute()))} · ${esc(bisText(n.tage))}</small></div>` : '<div class="ge-ak-ns leise"><span>Nächster Schritt</span><b>Nichts offen</b></div>'}
      <div><div class="ge-ak-ab">Fristen${a.fristen.length > 4 ? `<button data-akfa>${st.akteFristenAlle ? 'Weniger' : `Alle ${a.fristen.length}`}</button>` : ''}</div>${fr || '<div class="ge-ak-z"><span class="ge-ak-rolle">keine</span></div>'}</div>
      <div><div class="ge-ak-ab">Beteiligte</div>${le || '<div class="ge-ak-z"><span class="ge-ak-rolle">noch niemand</span></div>'}</div>
      <div><div class="ge-ak-ab">Beträge</div>${ge || '<div class="ge-ak-z"><span class="ge-ak-rolle">keine</span></div>'}
        ${a.betraege.length ? `<div class="ge-ak-sum"><span>Summe</span><small>rechnet der Code in Cent</small><span>${esc(geldCent(s.cent))}</span></div>${s.offenCent ? `<div class="ge-ak-hinweis">davon offen ${esc(geldCent(s.offenCent))}, zahlst du selbst</div>` : ''}` : ''}
        ${s.ohneVerdacht ? `<div class="ge-ak-hinweis">${zahl(s.ohneVerdacht, 'verdächtiges Schriftstück zählt', 'verdächtige Schriftstücke zählen')} in keiner Summe</div>` : ''}${s.fremd ? `<div class="ge-ak-hinweis">${s.fremd} in fremder Währung, nicht in der Summe</div>` : ''}</div>
      ${a.nummern.length || a.schlagwoerter.length ? `<div><div class="ge-ak-ab">Woran Bürohengst sie erkennt</div><div class="ge-ak-woerter">${[...a.nummern, ...a.schlagwoerter].map((w) => `<span class="ge-tag n">${esc(w)}</span>`).join('')}</div></div>` : ''}
      <div class="akt"><button class="kn" data-akfinder>Im ${dateiManager} zeigen</button><button class="kn" data-akblaetter>Als Blätter</button></div></div>`;
  }

  async function nachher(t, ms) { if (t) toast(t, ms); await h.laden(true); }
  async function ja(o, id, akte) { try { const r = await post('/api/app/post/akten/zuordnen', { ordner: o, id, akte }); await nachher(`Liegt jetzt in der Akte „${akte}“. Rückweg: Rechtsklick › Zurück nach „${r.von}“.`, 5000); } catch (e) { toast(e.message, 4000); } }
  async function nein(o, id, akte) { try { await post('/api/app/post/akten/nein', { ordner: o, id, akte }); await nachher(`Bleibt in „${o}“. Bürohengst fragt dazu nicht mehr.`); } catch (e) { toast(e.message, 4000); } }
  async function zurueck(p) { try { const r = await post('/api/app/post/akten/zurueck', { ordner: p.ordner, id: p.id }); await nachher(`„${p.titel}“ liegt wieder in „${r.ordner}“.`); } catch (e) { toast(e.message, 4000); } }
  function andere(o, id, x, y, ohne) {
    const ziele = A.akten.filter((a) => a.name !== ohne && a.name !== o);
    menueAuf(x, y, [...ziele.map((a) => ({ text: a.name, icon: 'folder', tun: () => ja(o, id, a.name) })), ...(ziele.length ? ['-'] : []), { text: 'Neue Akte …', icon: 'plus', tun: () => neueAkte([{ ordner: o, id }]) }]);
  }
  function neueAkte(posten = [], vorschlagName = '', nummer = '') {
    const frei = Object.keys(FARBE).find((f) => !A?.akten.some((a) => a.farbe === f)) ?? 'blau';
    blattAuf({ titel: 'Neue Akte', text: `Eine Akte ist ein Ordner in der Ablage wie im ${dateiManager}. Bürohengst schlägt vor, was dazu passt; hinein kommt nur, was du bestätigst.`, knopf: 'Anlegen',
      felder: [{ id: 'name', name: 'Name', platzhalter: 'Zum Beispiel: Autokauf', wert: vorschlagName }, { id: 'nummern', name: 'Nummern', platzhalter: 'Geschäftszahl, Aktenzeichen … (mit Komma)', wert: nummer },
        { id: 'schlagwoerter', name: 'Schlagwörter', platzhalter: 'Wörter, die dazu passen (mit Komma)' }],
      tun: async (w) => {
        const teile = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
        const r = await post('/api/app/post/akten/neu', { name: w.name, farbe: frei, nummern: teile(w.nummern), schlagwoerter: teile(w.schlagwoerter), posten });
        st.ansicht = 'akte'; st.akte = r.name; h.sichern();
        await nachher(`Akte „${r.name}“ ist angelegt${r.gelegt.length ? `, ${zahl(r.gelegt.length, 'Schriftstück', 'Schriftstücke')} darin` : ''}.`);
      } });
  }
  async function neuJa(n) {
    try {
      const frei = Object.keys(FARBE).find((f) => !A.akten.some((a) => a.farbe === f)) ?? 'blau';
      const r = await post('/api/app/post/akten/neu', { name: n.name, farbe: frei, nummern: [n.nummer], posten: n.posten.map((p) => ({ ordner: p.ordner, id: p.id })) });
      st.ansicht = 'akte'; st.akte = r.name; h.sichern();
      await nachher(`Akte „${r.name}“ ist angelegt, ${zahl(r.gelegt.length, 'Schriftstück', 'Schriftstücke')} darin.`);
    } catch (e) { toast(e.message, 4000); }
  }

  function oeffnen(name) { h.sucheLeeren(); st.ansicht = 'akte'; st.akte = name; h.sichern(); h.alles(); }
  function klick(e) {
    const k = (s) => e.target.closest(s);
    if (k('[data-akneu]')) { neueAkte(); return true; }
    if (k('[data-akv]')) { h.sucheLeeren(); st.ansicht = 'vorschlaege'; h.sichern(); h.alles(); return true; }
    if (k('[data-akalle]')) { st.akteAlle = !st.akteAlle; h.alles(); return true; }
    const f = k('[data-akf]'); if (f) { st.akteFilter = f.dataset.akf; h.sichern(); mitte(); return true; }
    const ak = k('[data-akte]'); if (ak) { oeffnen(ak.dataset.akte); return true; }
    const vo = k('[data-vo]');
    if (vo) {
      const [o, id, akte] = [vo.dataset.vo, vo.dataset.vid, vo.dataset.vakte];
      if (k('[data-ja]')) ja(o, id, akte);
      else if (k('[data-nein]')) nein(o, id, akte);
      else if (k('[data-andere]')) { const r = k('[data-andere]').getBoundingClientRect(); andere(o, id, r.left, r.bottom + 4, akte); }
      return true;
    }
    const nn = k('[data-nnum]');
    if (nn) {
      const n = A.neu.find((x) => x.nummer === nn.dataset.nnum); if (!n) return true;
      if (k('[data-nja]')) neuJa(n);
      else if (k('[data-nnein]')) post('/api/app/post/akten/neu-nein', { nummer: n.nummer }).then(() => nachher('Bürohengst schlägt für diese Nummer keine Akte mehr vor.')).catch((x) => toast(x.message, 4000));
      return true;
    }
    const en = k('[data-entwurf]'); if (en) { const [o, id] = en.dataset.entwurf.split('|'); const p = h.postenVon(o, id); if (p) { st.wahl = { ordner: o, id }; h.entwurfZeigen(p); } return true; }
    const ze = k('[data-zeigen]'); if (ze) { const [o, id] = ze.dataset.zeigen.split('|'); st.wahl = { ordner: o, id }; h.ordnerOeffnen(o, { behalten: true }); return true; }
    if (zeigt()) {
      const b = k('[data-id]'); if (b) { st.wahl = { ordner: b.dataset.o, id: b.dataset.id }; h.sichern(); h.c.mitte.querySelectorAll('.ge-ak-e[data-id]').forEach((x) => x.classList.toggle('on', x === b)); return true; }
    }
    return false;
  }
  function rechtsKlick(e) {
    const a = akteVon(st.akte); if (!a) return;
    if (e.target.closest('[data-akfinder]')) post('/api/app/post/finder', { ordner: a.name }).catch((x) => toast(x.message, 4000));
    else if (e.target.closest('[data-akblaetter]')) h.ordnerOeffnen(a.name);
    else if (e.target.closest('[data-akfa]')) { st.akteFristenAlle = !st.akteFristenAlle; rechts(); }
  }
  function menue(e) {
    if (!zeigt()) return false;
    const b = e.target.closest('.ge-ak-e[data-id]'); if (!b) return false;
    e.preventDefault();
    const p = h.postenVon(b.dataset.o, b.dataset.id), a = akteVon(st.akte), x = a?.posten.find((y) => y.ordner === b.dataset.o && y.id === b.dataset.id); if (!p) return true;
    const w = { ordner: p.ordner, id: p.id };
    menueAuf(e.clientX, e.clientY, [{ text: 'Original öffnen', icon: 'external-link', tun: () => post('/api/app/post/oeffnen', w).catch((y) => toast(y.message, 4000)) },
      { text: 'Ansehen (Blätter)', icon: 'file-text', tun: () => { st.wahl = w; h.ordnerOeffnen(p.ordner, { behalten: true }); } },
      { text: x?.akte_von ? `Zurück nach „${x.akte_von}“` : 'Aus der Akte nehmen', icon: 'rotate-ccw', tun: () => zurueck(p) },
      '-', { text: `Im ${dateiManager} zeigen`, icon: 'folder', tun: () => post('/api/app/post/finder', w).catch((y) => toast(y.message, 4000)) }]);
    return true;
  }
  function kopf(s, hk) {
    s.innerHTML = st.ansicht === 'akte' ? '<b data-a="zeitstrahl" class="on">Zeitstrahl</b><b data-a="blaetter">Blätter</b>' : ''; s.hidden = st.ansicht !== 'akte';
    hk.innerHTML = `${h.sym('folder')}Neue Akte`; hk.title = 'Neue Akte als Ordner in der Ablage';
  }
  function dar(a) { if (a === 'blaetter' && akteVon(st.akte)) h.ordnerOeffnen(st.akte); }
  const zuordnen = (p, akte) => ja(p.ordner, p.id, akte);
  return { laden, pruefen, zeigt, links, karten, mitte, rechts, klick, rechtsKlick, menue, kopf, dar, neueAkte, zuordnen, daten: () => A, istAkte: (n) => !!akteVon(n) };
}
