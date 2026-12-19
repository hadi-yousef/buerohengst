import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

export const SCHLUESSEL = randomBytes(32).toString('base64url');
export const nurKoepfe = (adresse) => ({ Origin: new URL(adresse).origin, 'Sec-Fetch-Site': 'same-origin' });
export const fenster = (adresse) => ({ ...nurKoepfe(adresse), 'X-Engine-Fenster': SCHLUESSEL });
export const fensterSkript = (adresse) => `if (window.top === window && self.origin === ${JSON.stringify(new URL(adresse).origin)} && location.pathname.indexOf('/app/') === 0) window.__engineFenster = ${JSON.stringify(SCHLUESSEL)};`;
export function mitHuelle(args, opt = {}) {
  const s = opt.stdio ?? 'pipe', stdio = Array.isArray(s) ? [...s] : [s, s, s]; stdio[0] = 'pipe';
  const k = spawn(process.execPath, args, { ...opt, stdio, env: { ...(opt.env ?? process.env), ENGINE_FENSTER_LEITUNG: '1' } });
  k.stdin.on('error', () => {}); k.stdin.end(`${SCHLUESSEL}\n`);
  return k;
}
