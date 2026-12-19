import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { echt } from './heimat.mjs';

export const AUSWEIS_KOPF = 'x-engine-ausweis';
export const ausweisOrdner = () => resolve(process.env.ENGINE_AUSWEIS_ORDNER || join(homedir(), '.config', 'engines', 'ausweise'));
export const ausweisDatei = (wurzel) => join(ausweisOrdner(), `engine-${createHash('sha256').update(echt(wurzel)).digest('hex').slice(0, 16)}.json`);
const gut = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);

export function ausweisLesen(wurzel) {
  try { const o = JSON.parse(readFileSync(ausweisDatei(wurzel), 'utf8')); return gut(o?.ausweis) ? o : null; } catch { return null; }
}
export function ausweisSichern(wurzel, { name = '', adresse } = {}) {
  const da = ausweisLesen(wurzel); if (da && (adresse === undefined || da.adresse === adresse)) return da;
  const o = ausweisOrdner(), d = ausweisDatei(wurzel);
  const neu = { engine: String(name).slice(0, 80), ausweis: da?.ausweis ?? randomBytes(32).toString('hex'), ...(adresse !== undefined ? { adresse } : da?.adresse ? { adresse: da.adresse } : {}) };
  mkdirSync(o, { recursive: true, mode: 0o700 }); try { chmodSync(o, 0o700); } catch { }
  writeFileSync(`${d}.neu`, JSON.stringify(neu) + '\n', { mode: 0o600 }); try { chmodSync(`${d}.neu`, 0o600); } catch { }
  renameSync(`${d}.neu`, d);
  return neu;
}
export function ausweisGilt(wurzel, s) {
  const a = ausweisLesen(wurzel)?.ausweis; if (!a || typeof s !== 'string' || s.length !== a.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(s));
}
