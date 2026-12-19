import { createHash } from 'node:crypto';

const UMLAUT = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' };
export const ascii = (t) => String(t ?? '').replace(/[äöüÄÖÜß]/g, (c) => UMLAUT[c]).normalize('NFKD').replace(/[^A-Za-z0-9]/g, '');

export function paketNamen(e = {}) {
  const name = String(e.name ?? '').trim() || 'Engine', ordner = ascii(name) || 'Engine';
  const kennung = e.paket?.kennung || `io.github.kaiser-hadi.${ordner.toLowerCase()}`;
  const h = createHash('sha1').update(`engine-paket:${kennung}`).digest('hex');
  const appId = `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`.toUpperCase();
  return { name, ordner, kennung, appId, version: e.version ? String(e.version) : null, kurz: String(e.kurz ?? '').split(/(?<=\.)\s/)[0].slice(0, 120) };
}
