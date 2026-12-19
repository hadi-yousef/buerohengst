const MIN = { links: 180, rechts: 260 }, MITTE_MIN = 400;
const VAR = { links: '--bl', rechts: '--br' };
const ID = (x) => document.getElementById(x);
const griffe = {};
let bereit = false;

function art() {
  const d = document.body.dataset;
  return [d.bereich ?? '', d.aufnahme ? 'aufnahme' : '', d.stufen != null ? 'stufen' : '', d.agRechts ?? ''].filter(Boolean).join(':');
}
const VOR = 'engine:spalte-', schluessel = (seite) => `${VOR}${seite}:${art()}`;
export const umgezogen = Promise.resolve();
function umziehen(alt = []) {
  let n = 0;
  try {
    const da = []; for (let i = 0; i < localStorage.length; i++) da.push(localStorage.key(i));
    for (const vor of [].concat(alt ?? [])) for (const k of da) {
      if (typeof k !== 'string' || !vor || !k.startsWith(vor) || vor === VOR) continue;
      const neu = VOR + k.slice(vor.length);
      if (localStorage.getItem(neu) == null) localStorage.setItem(neu, localStorage.getItem(k));
      localStorage.removeItem(k); n++;
    }
  } catch { }
  return n > 0;
}
const offen = (seite) => { const m = ID('mitte'), f = ID(seite); return !!f && !f.hidden && !m.classList.contains(`ohne-${seite}`); };
const breite = (seite) => (offen(seite) ? ID(seite).getBoundingClientRect().width : 0);

function stelle() {
  const m = ID('mitte'), mr = m.getBoundingClientRect(), luecke = parseFloat(getComputedStyle(m).columnGap) || 0;
  for (const seite of ['links', 'rechts']) {
    const g = griffe[seite]; g.hidden = !offen(seite); if (g.hidden) continue;
    const fr = ID(seite).getBoundingClientRect(), kante = seite === 'links' ? fr.right + luecke / 2 : fr.left - luecke / 2;
    g.style.left = `${kante - mr.left - 6}px`;
  }
}
function setzen(seite, px) {
  const m = ID('mitte');
  if (px == null) m.style.removeProperty(VAR[seite]);
  else {
    const andere = breite(seite === 'links' ? 'rechts' : 'links');
    const hoch = Math.max(MIN[seite], m.getBoundingClientRect().width - andere - MITTE_MIN - 24);
    m.style.setProperty(VAR[seite], `${Math.round(Math.min(hoch, Math.max(MIN[seite], px)))}px`);
  }
  stelle();
}
function gemerkt(seite) { try { const v = localStorage.getItem(schluessel(seite)); return v ? +v : null; } catch { return null; } }
function anwenden() { for (const seite of ['links', 'rechts']) setzen(seite, gemerkt(seite)); }

function griffBauen(seite) {
  const g = document.createElement('div'); g.className = `spalten-griff ${seite}`; g.hidden = true;
  g.title = 'Ziehen: breiter oder schmaler · Doppelklick: Standardbreite';
  g.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); g.setPointerCapture(e.pointerId); g.classList.add('zieht'); document.body.classList.add('spalte-zieht');
    const x0 = e.clientX, w0 = ID(seite).getBoundingClientRect().width, richtung = seite === 'links' ? 1 : -1;
    const zug = (ev) => setzen(seite, w0 + richtung * (ev.clientX - x0));
    const los = () => {
      g.removeEventListener('pointermove', zug); g.removeEventListener('pointerup', los); g.removeEventListener('pointercancel', los);
      g.classList.remove('zieht'); document.body.classList.remove('spalte-zieht');
      try { localStorage.setItem(schluessel(seite), String(Math.round(ID(seite).getBoundingClientRect().width))); } catch { }
    };
    g.addEventListener('pointermove', zug); g.addEventListener('pointerup', los); g.addEventListener('pointercancel', los);
  });
  g.addEventListener('dblclick', () => { try { localStorage.removeItem(schluessel(seite)); } catch { } setzen(seite, null); });
  ID('mitte').append(g); griffe[seite] = g;
}

export function spaltenGriff() {
  if (!bereit) {
    bereit = true; griffBauen('links'); griffBauen('rechts');
    const ro = new ResizeObserver(() => stelle()); for (const f of ['mitte', 'links', 'rechts']) ro.observe(ID(f));
    new MutationObserver(() => anwenden()).observe(document.body, { attributes: true, attributeFilter: ['data-bereich', 'data-aufnahme', 'data-stufen', 'data-ag-rechts'] });
    addEventListener('resize', () => anwenden());
  }
  anwenden();
}
