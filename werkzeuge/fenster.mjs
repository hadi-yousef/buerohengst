import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { befehle } from './agent-shell.mjs';
import { KOPF } from './fenster-schluessel.mjs';

const LOKAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
export const fensterKoepfe = (req) => {
  const h = String(req.headers.host ?? ''), o = req.headers.origin;
  return LOKAL.test(h) && o === `http://${h}` && req.headers['sec-fetch-site'] === 'same-origin';
};
const SCHUTZ = { streng: true, gilt: () => false, agent: () => false };
export function fensterSchutz({ streng = true, gilt = () => false } = {}) { SCHUTZ.streng = streng !== false; SCHUTZ.gilt = gilt; }
export const fensterStreng = () => SCHUTZ.streng;
export const schluesselGilt = (req) => { const s = req.headers[KOPF]; return typeof s === 'string' && s.length > 0 && SCHUTZ.gilt(s) === true; };
export function agentWegErlauben(pruefung) { SCHUTZ.agent = typeof pruefung === 'function' ? pruefung : () => false; }
export const ausDemFenster = (req) => (fensterKoepfe(req) && (!SCHUTZ.streng || schluesselGilt(req))) || SCHUTZ.agent(req) === true;
function privateV4(a, b) {
  return a === 0 || a === 10 || a === 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31
    || a === 192 && b === 168 || a === 100 && b >= 64 && b <= 127 || a >= 224;
}
function privateIp(ip) {
  if (isIP(ip) === 4) return privateV4(...ip.split('.').map(Number));
  if (isIP(ip) !== 6) return true;
  let h; try { h = new URL('http://[' + ip + ']').hostname.slice(1, -1); } catch { return true; }
  if (/^::|^(?:f[cd]|fe[89ab]|ff)|^64:ff9b:/i.test(h)) return true;
  if (h.startsWith('2002:')) {
    const wort = parseInt(h.split(':')[1] || '0', 16);
    return privateV4(wort >> 8, wort & 255);
  }
  return false;
}

function hostVon(adresse) {
  if (typeof adresse !== 'string' || /[\\\s\x00-\x1f\x7f]/.test(adresse)) return '';
  try {
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(adresse) || /^file:/i.test(adresse)) return '';
    return new URL(adresse.replace(/^[a-z][a-z0-9+.-]*:/i, 'http:')).hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  } catch { return ''; }
}
export function browserGesperrt(adresse, antworten = []) {
  const h = hostVon(adresse);
  if (!h) return 'Adresse unlesbar, kein HTTP-Ziel oder nicht eindeutig (Weiterleitung, Proxy, weitere Schalter)';
  if (isIP(h)) return privateIp(h) ? 'Adresse auf diesem Rechner oder im Heimnetz' : '';
  if (!h.includes('.') || /(?:^|\.)(?:localhost|local|lan|home|home\.arpa|localdomain|intranet|internal|box|ip|corp|ts\.net)$/.test(h)) return 'Lokaler Rechnername';
  if (!antworten.length) return 'Namensauflösung fehlt';
  return antworten.some(a => privateIp(a.address)) ? 'Namensauflösung führt zu einer lokalen oder unbekannten Adresse' : '';
}
export async function adressGrund(adresse, aufloesen = lookup) {
  const grund = browserGesperrt(adresse);
  if (grund !== 'Namensauflösung fehlt') return grund;
  try { return browserGesperrt(adresse, await aufloesen(hostVon(adresse), { all: true })); }
  catch { return 'Namensauflösung fehlgeschlagen'; }
}

const WEB_BEFEHL = /^(invoke-webrequest|iwr|invoke-restmethod|irm|start-bitstransfer|new-webserviceproxy|test-netconnection|tnc|test-connection|bitsadmin)$/;
export function adressZiele(n, input = {}) {
  if (n === 'Bash') {
    const ziele = [];
    for (const [exe, ...args] of befehle(input.command).liste) {
      const p = exe.toLowerCase().split(/[\\/]/).at(-1).replace(/\.exe$/, '');
      if (!['curl', 'wget', 'open', 'xdg-open'].includes(p)) {
        if (/^(echo|printf|write-output|write-host)$/.test(p)) continue;
        const gefunden = [exe, ...args].map(x => x.replace(/^-{1,2}[\w-]+[=:]/, '').replace(/^['"]|['"]$/g, '')).filter(x => /^[a-z][a-z0-9+.-]*:\/\//i.test(x) && !/^file:/i.test(x));
        ziele.push(...gefunden);
        if (WEB_BEFEHL.test(p) && !gefunden.length) return [''];
        continue;
      }
      const urls = args.filter(x => /^https?:\/\//i.test(x));
      if (p.endsWith('open') && !urls.length && args.every(x => !/[:$]/.test(x))) continue;
      if (!urls.length) return [''];
      for (let i = 0; i < args.length; i++) {
        const x = args[i];
        if (urls.includes(x)) continue;
        if (x === '-o' || x === '--output') { i++; continue; }
        if (!/^-[sSfIq]+$/.test(x)) return [''];
      }
      ziele.push(...urls);
    }
    return [...new Set(ziele)];
  }
  const ziele = ['url', 'adresse', 'uri', 'address', 'href', 'urls'].filter(k => Object.hasOwn(input, k)).flatMap(k => [input[k]].flat());
  if (/^mcp__/.test(n)) (function sammle(x, k, tiefe) {
    if (ziele.length > 200 || tiefe > 6) return;
    if (typeof x === 'string') { if (/^\s*(?:https?|wss?|ftp|file):/i.test(x)) ziele.push(x); else if (/^(host|hostname|server|ip|domain|rechner)$/i.test(k) && x) ziele.push('http://' + x); }
    else if (Array.isArray(x)) for (const y of x) sammle(y, k, tiefe + 1);
    else if (x && typeof x === 'object') for (const [kk, y] of Object.entries(x)) sammle(y, kk, tiefe + 1);
  })(input, '', 0);
  if (!ziele.length && (n === 'WebFetch' || /browser.*(?:open|oeffnen|navigate)|open_url|open_address/i.test(n))) return [''];
  return [...new Set(ziele)];
}
