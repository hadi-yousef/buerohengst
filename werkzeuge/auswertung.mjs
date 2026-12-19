import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

export const GESPRAECH_DATEI = /^[0-9a-f-]{36}\.json$/;
export const echt = (g) => Array.isArray(g?.verlauf) && g.verlauf.some((e) => e?.typ === 'ich');
export async function gespraecheLesen(ordner, { auslassen = null } = {}) {
  let namen = []; try { namen = (await readdir(ordner)).filter((f) => GESPRAECH_DATEI.test(f)); } catch { return []; }
  const aus = [];
  for (const f of namen) {
    const id = f.slice(0, -5), pfad = join(ordner, f);
    try {
      if (auslassen && auslassen(id, (await stat(pfad)).mtimeMs)) continue;
      const g = JSON.parse(await readFile(pfad, 'utf8'));
      if (echt(g)) aus.push({ ...g, id: typeof g.id === 'string' ? g.id : id });
    } catch { }
  }
  return aus;
}

const zwei = (n) => String(n).padStart(2, '0');
export const tagVon = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`; };
const mitternacht = (ms, n = 0) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n).getTime(); };
const zahl = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const rang = (sortiert, prozent) => (sortiert.length ? sortiert[Math.ceil((prozent * sortiert.length) / 100) - 1] : null);
export const tageWert = (x) => { const t = Number(x); return Number.isInteger(t) && t >= 1 && t <= 365 ? t : 7; };

export function auswerten(gespraeche, { tage = 7, jetzt = Date.now() } = {}) {
  tage = tageWert(tage);
  const von = mitternacht(jetzt, tage - 1), bis = jetzt, davorVon = mitternacht(jetzt, 2 * tage - 1);
  const s = { gespraeche: 0, nachrichten: 0, zuege: 0, fehler: 0, zuegeMitFehler: 0, usd: 0, mitWert: 0, dauern: [],
    rueckfragen: { gestellt: 0, erlaubt: 0, abgelehnt: 0, zurueckgestellt: 0, immer: 0 }, werkzeuge: new Map() };
  const davor = { gespraeche: 0, nachrichten: 0, zuege: 0, fehlerZahl: 0 };
  const TAGE = new Map(), tagVonZeit = (z) => { const k = tagVon(z); let t = TAGE.get(k); if (!t) TAGE.set(k, (t = { zuege: 0, fehler: 0, g: new Map() })); return t; };
  for (const g of gespraeche) {
    if (!echt(g)) continue;
    let stand = null, zugFehler = false, aktiv = false, aktivDavor = false;
    const offen = new Map(), titel = String(g.titel ?? '').slice(0, 120) || 'Gespräch';
    for (const e of g.verlauf) {
      if (!e || typeof e !== 'object') continue;
      const z = typeof e.zeit === 'number' ? e.zeit : null, drin = z !== null && z >= von && z <= bis, vorher = z !== null && z >= davorVon && z < von;
      if ((drin || vorher) && (e.typ === 'ich' || e.typ === 'fertig' || e.typ === 'fehler')) {
        const t = tagVonZeit(z), x = t.g.get(g.id) ?? { id: g.id, titel, zuege: 0, fehler: 0, nachrichten: 0, zeit: z };
        if (e.typ === 'fertig') { t.zuege++; x.zuege++; } else if (e.typ === 'fehler') { t.fehler++; x.fehler++; } else x.nachrichten++;
        t.g.set(g.id, x);
        if (vorher) { if (e.typ === 'ich') { davor.nachrichten++; aktivDavor = true; } else if (e.typ === 'fertig') davor.zuege++; else davor.fehlerZahl++; }
      }
      switch (e.typ) {
        case 'ich':
          if (!e.nachgeschoben && !e.rueckfrage) zugFehler = false;
          if (drin) { s.nachrichten++; aktiv = true; }
          break;
        case 'fehler':
          zugFehler = true;
          if (drin) s.fehler++;
          break;
        case 'fertig': {
          const k = zahl(e.kosten); let wert = null;
          if (k !== null && k >= 0 && !(k === 0 && zugFehler)) { wert = stand !== null && k >= stand ? k - stand : k; stand = k; }
          if (drin) {
            s.zuege++; if (zugFehler) s.zuegeMitFehler++;
            const d = zahl(e.dauer); if (d !== null && d > 0) s.dauern.push(d);
            if (wert !== null) { s.usd += wert; s.mitWert++; }
          }
          zugFehler = false;
          break;
        }
        case 'frage': if (drin) s.rueckfragen.gestellt++; break;
        case 'entschieden':
          if (!drin) break;
          if (e.zurueck) s.rueckfragen.zurueckgestellt++; else if (e.erlaubt === true) s.rueckfragen.erlaubt++; else s.rueckfragen.abgelehnt++;
          if (e.immer === true) s.rueckfragen.immer++;
          break;
        case 'werkzeug': {
          if (!drin) break;
          const n = String(e.name ?? 'Werkzeug').slice(0, 120), w = s.werkzeuge.get(n) ?? { name: n, anzahl: 0, fehlgeschlagen: 0 };
          w.anzahl++; s.werkzeuge.set(n, w); if (e.id !== undefined) offen.set(e.id, n);
          break;
        }
        case 'werkzeug-ende':
          if (offen.has(e.id)) { if (e.ok === false) s.werkzeuge.get(offen.get(e.id)).fehlgeschlagen++; offen.delete(e.id); }
          break;
        default: break;
      }
    }
    if (aktiv) s.gespraeche++;
    if (aktivDavor) davor.gespraeche++;
  }
  const sortiert = [...s.dauern].sort((a, b) => a - b);
  const tagAus = (n) => { const k = tagVon(mitternacht(jetzt, n)), t = TAGE.get(k); return { tag: k, zuege: t?.zuege ?? 0, fehler: t?.fehler ?? 0, gespraeche: t ? [...t.g.values()].sort((a, b) => a.zeit - b.zeit) : [] }; };
  return {
    zeitraum: { tage, von, bis },
    gespraeche: s.gespraeche, nachrichten: s.nachrichten, zuege: s.zuege, fehlerZahl: s.fehler, zuegeMitFehler: s.zuegeMitFehler,
    fehlerquote: s.zuege ? Math.round((s.zuegeMitFehler / s.zuege) * 1e4) / 1e4 : null,
    antwortzeit: { median: rang(sortiert, 50), p90: rang(sortiert, 90), werte: sortiert.length },
    verbrauch: { usd: s.mitWert ? Math.round(s.usd * 1e6) / 1e6 : null, zuege: s.mitWert, ohneWert: s.zuege - s.mitWert },
    rueckfragen: s.rueckfragen,
    werkzeuge: [...s.werkzeuge.values()].sort((a, b) => b.anzahl - a.anzahl || a.name.localeCompare(b.name, 'de')),
    jeTag: Array.from({ length: tage }, (_, i) => tagAus(tage - 1 - i)),
    davor: { von: davorVon, bis: von - 1, ...davor, jeTag: Array.from({ length: tage }, (_, i) => tagAus(2 * tage - 1 - i)) },
  };
}

export async function auswertung(ordner, { tage, jetzt = Date.now() } = {}) { return auswerten(await gespraecheLesen(ordner), { tage, jetzt }); }
