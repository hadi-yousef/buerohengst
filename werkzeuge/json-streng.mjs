import { existsSync, readFileSync } from 'node:fs';

const istObjekt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function liesStreng(pfad, vorgabe = {}, { name = pfad } = {}) {
  if (!existsSync(pfad)) return typeof vorgabe === 'function' ? vorgabe() : vorgabe;
  let o; try { o = JSON.parse(readFileSync(pfad, 'utf8')); } catch { o = undefined; }
  if (!istObjekt(o)) throw Object.assign(new Error(`${name} ist beschädigt (kein gültiges JSON). Nichts geschrieben, bitte die Datei ansehen.`), { code: 409 });
  return o;
}

export function kaputt(pfad) { try { liesStreng(pfad); return false; } catch { return true; } }
