import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { heimatPruefen } from './heimat.mjs';

export const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
heimatPruefen(WURZEL);
export const DATEN = process.env.ENGINE_DATEN ? resolve(process.env.ENGINE_DATEN) : WURZEL;
export const STAND_ORDNER = process.env.ENGINE_STAND_ORDNER || join(DATEN, 'ausgabe', 'werkstatt');
const gueltig = (id) => /^[a-z0-9][a-z0-9-]{0,60}$/.test(String(id));

export function standMelden(id, text, { bilder = [], video = null, fertig = false, fehler = false, titel = null, schritt = null, von = null } = {}) {
  if (!gueltig(id)) throw new Error('Kennung: Kleinbuchstaben, Ziffern und Bindestriche, z. B. messung-1');
  const d = join(STAND_ORDNER, id), p = join(d, 'stand.json'); mkdirSync(d, { recursive: true });
  let st = { schritte: [], bilder: [], video: null };
  let roh;
  try { roh = readFileSync(p); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (roh) {
    try {
      const alt = JSON.parse(roh);
      if (!alt || Array.isArray(alt) || typeof alt !== 'object'
          || !Array.isArray(alt.schritte ?? []) || !Array.isArray(alt.bilder ?? [])) throw new Error('Ungültiger Stand');
      st = { ...st, ...alt, schritte: alt.schritte ?? [], bilder: alt.bilder ?? [] };
    } catch {
      writeFileSync(p + '.kaputt-' + randomUUID(), roh, { flag: 'wx' });
    }
  }
  const zeit = Date.now();
  if (text) st.schritte = [...st.schritte, { zeit, text: String(text).slice(0, 300), ...(fehler ? { fehler: true } : {}) }].slice(-60);
  for (const b of bilder) { if (!existsSync(join(d, b))) throw new Error(`Bild fehlt: ${b}`); st.bilder = [{ pfad: b, zeit }, ...st.bilder.filter((x) => x.pfad !== b)].slice(0, 24); }
  if (video) { if (!existsSync(join(d, video))) throw new Error(`Video fehlt: ${video}`); st.video = { pfad: video, zeit, groesse: statSync(join(d, video)).size }; }
  if (titel) st.titel = titel;
  if (schritt != null) { st.schritt = Number(schritt); if (von != null) st.von = Number(von); }
  st.fehler = !!fehler; st.laeuft = !fertig; st.zeit = zeit;
  const neu = p + '.' + randomUUID() + '.neu'; writeFileSync(neu, JSON.stringify(st, null, 1)); renameSync(neu, p);
  return st;
}
export function staende() {
  if (!existsSync(STAND_ORDNER)) return [];
  const aus = [];
  for (const id of readdirSync(STAND_ORDNER)) { try { aus.push({ id, ...JSON.parse(readFileSync(join(STAND_ORDNER, id, 'stand.json'), 'utf8')) }); } catch { } }
  return aus.sort((a, b) => b.zeit - a.zeit);
}

if ((await import('./als-befehl.mjs')).alsBefehl(import.meta.url)) {
  const { ende } = await import('./beenden.mjs'), a = process.argv.slice(2), alle = (n) => a.flatMap((x, i) => (x === n ? [a[i + 1]] : [])), ein = (n) => alle(n)[0];
  if (!a[0]) { console.log('Aufruf: node werkzeuge/stand.mjs <id> "Text" [--schritt n --von m] [--bild x.png …] [--video f.mp4] [--titel Name] [--fehler] [--fertig]'); ende(1); }
  const text = a[1] && !a[1].startsWith('--') ? a[1] : '';
  const st = standMelden(a[0], text, { bilder: alle('--bild'), video: ein('--video'), fertig: a.includes('--fertig'), fehler: a.includes('--fehler'), titel: ein('--titel'), schritt: ein('--schritt'), von: ein('--von') });
  console.log(`${a[0]}: ${st.schritte.length} Schritte, ${st.bilder.length} Bilder${st.video ? ', Video' : ''}, ${st.fehler ? 'Fehler' : st.laeuft ? 'läuft' : 'fertig'}`);
}
