import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export const KOPF = 'x-engine-fenster';
export const zufall = () => randomBytes(32).toString('base64url');
const hash = (t) => createHash('sha256').update(String(t)).digest();
export const gleich = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length > 0 && b.length > 0 && timingSafeEqual(hash(a), hash(b));

export const schluesselAus = (zeile) => /[A-Za-z0-9_-]{32,200}/.exec(String(zeile ?? ''))?.[0] ?? '';

export function zeileLesen(strom, ms = 5000) {
  return new Promise((ok) => {
    let t = '', fertig = false;
    const ende = () => { if (fertig) return; fertig = true; clearTimeout(uhr); strom.off('data', daten); strom.off('end', ende); strom.off('error', ende); try { strom.destroy(); } catch { } const i = t.indexOf('\n'); ok(i >= 0 ? t.slice(0, i) : t); };
    const daten = (d) => { t += d; if (t.includes('\n') || t.length > 4096) ende(); };
    const uhr = setTimeout(ende, ms);
    try { strom.setEncoding('utf8'); strom.on('data', daten); strom.on('end', ende); strom.on('error', ende); strom.resume?.(); } catch { ende(); }
  });
}

const ZEICHEN = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const FALSCH_MAX = 5, SPERRE_MS = 60e3, CODE_FRIST_MS = 300e3, CODES_MAX = 3, SCHLUESSEL_MAX = 50;
const codeNeu = () => Array.from({ length: 8 }, () => ZEICHEN[randomInt(ZEICHEN.length)]).join('');
export const codeForm = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;
export const codeLesen = (t) => String(t ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function fensterLager({ huelle = '', alt = false, terminal = null, jetzt = Date.now } = {}) {
  const intern = zufall(), schluessel = new Set(huelle ? [huelle] : []), codes = new Map();
  const art = huelle ? 'huelle' : alt ? 'alt' : 'code';
  let falsch = 0, gesperrtBis = 0;
  const zeigen = (code) => { if (terminal?.isTTY) terminal.write(`Browser-Fenster freischalten: Code ${codeForm(code)} (gilt einmal; im Browser eingeben, sobald er danach fragt)\n`); };
  function neuerCode({ imTerminal = false } = {}) {
    for (const [c, e] of codes) if (e.bis && e.bis < jetzt()) codes.delete(c);
    while (codes.size >= CODES_MAX) codes.delete(codes.keys().next().value);
    const code = codeNeu(); codes.set(code, { bis: imTerminal ? 0 : jetzt() + CODE_FRIST_MS, terminal: imTerminal });
    if (imTerminal) zeigen(code);
    return codeForm(code);
  }
  function koppeln(eingabe) {
    if (jetzt() < gesperrtBis) return { fehler: `Zu viele falsche Codes. In ${Math.ceil((gesperrtBis - jetzt()) / 1000)} s noch einmal versuchen.`, code: 429 };
    const c = codeLesen(eingabe);
    let treffer = null; for (const [k, e] of codes) if (gleich(k, c) && (!e.bis || e.bis >= jetzt())) treffer = [k, e];
    if (!treffer) {
      if (++falsch >= FALSCH_MAX) { falsch = 0; gesperrtBis = jetzt() + SPERRE_MS; }
      return { fehler: codes.size ? 'Der Code stimmt nicht oder wurde schon benutzt.' : 'Für diese Engine gibt es gerade keinen Code. Karten und Rechte gehen im Fenster der App.', code: 403 };
    }
    codes.delete(treffer[0]); falsch = 0;
    const neu = zufall(); schluessel.add(neu);
    while (schluessel.size > SCHLUESSEL_MAX) { const erster = [...schluessel].find((s) => s !== huelle); if (!erster) break; schluessel.delete(erster); }
    if (treffer[1].terminal && terminal?.isTTY) neuerCode({ imTerminal: true });
    return { schluessel: neu };
  }
  if (art === 'code' && terminal?.isTTY) neuerCode({ imTerminal: true });
  return { intern, art, schluessel: () => [...schluessel], gilt: (s) => [...schluessel].some((x) => gleich(x, s)), neuerCode, koppeln, offen: () => codes.size };
}

export async function debugZu(log = () => {}) {
  if (process.platform !== 'win32') try { process.on('SIGUSR1', () => {}); } catch { }
  try { const inspector = await import('node:inspector'); if (inspector.url()) { inspector.close(); log('Debug-Anschluss dieses Prozesses geschlossen (F-149)'); } } catch { }
}
export const debugSchalter = () => (process.allowedNodeEnvironmentFlags.has('--disable-sigusr1') ? ['--disable-sigusr1'] : []);
