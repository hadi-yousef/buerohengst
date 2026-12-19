import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { anrede, nutzerName } from '../public/nutzer.js';

export { anrede };
export function nutzerLesen(wurzel = join(import.meta.dirname, '..')) {
  try { return nutzerName(JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).nutzer); } catch { return ''; }
}
export const N = anrede(nutzerLesen());
