const TAG = 86400000;
const teile = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? '')); return m ? [+m[1], +m[2], +m[3]] : null; };
const utc = (iso) => { const t = teile(iso); return t ? Date.UTC(t[0], t[1] - 1, t[2]) : NaN; };
export function istDatum(iso) {
  const t = teile(iso); if (!t) return false;
  const d = new Date(utc(iso)); return d.getUTCFullYear() === t[0] && d.getUTCMonth() === t[1] - 1 && d.getUTCDate() === t[2];
}
export const tageZwischen = (a, b) => Math.round((utc(String(b).slice(0, 10)) - utc(String(a).slice(0, 10))) / TAG);
export const plusTage = (iso, n) => new Date(utc(iso) + n * TAG).toISOString().slice(0, 10);
export const heuteLokal = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const wochentag = (iso) => (istDatum(iso) ? WT[new Date(utc(iso)).getUTCDay()] : '');
export function datumKurz(iso, heute) {
  const t = teile(iso); if (!t || !istDatum(iso)) return '';
  const jahr = heute && teile(heute)?.[0] !== t[0] ? String(t[0]) : '';
  return `${String(t[2]).padStart(2, '0')}.${String(t[1]).padStart(2, '0')}.${jahr}`;
}
export const tagKurz = (iso, heute) => (istDatum(iso) ? `${wochentag(iso)} ${datumKurz(iso, heute)}` : '');
export function bisText(tage) {
  if (!Number.isFinite(tage)) return '';
  if (tage === 0) return 'heute';
  if (tage === 1) return 'morgen';
  if (tage > 1) return `in ${tage} Tagen`;
  return tage === -1 ? 'seit gestern' : `seit ${-tage} Tagen`;
}
export function wannText(iso, heute) {
  if (!istDatum(String(iso ?? '').slice(0, 10))) return '';
  const n = tageZwischen(iso, heute);
  return n === 0 ? 'heute' : n === 1 ? 'gestern' : datumKurz(String(iso).slice(0, 10), heute);
}
export const dringlich = (tage) => (!Number.isFinite(tage) ? '' : tage < 0 ? 'r' : tage <= 14 ? 'o' : '');

export function geld(x) {
  const n = Math.round(Number(x) * 100); if (!Number.isFinite(n)) return '–';
  const a = Math.abs(n), ganz = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${n < 0 ? '−' : ''}${ganz},${String(a % 100).padStart(2, '0')}`;
}
export const euro = (x, waehrung = 'EUR') => `${geld(x)} ${!waehrung || waehrung === 'EUR' ? '€' : waehrung}`;
export function betragFormen(x) {
  const n = Math.round(Number(x) * 100); if (!Number.isFinite(n)) return [];
  const g = Math.floor(Math.abs(n) / 100), c = String(Math.abs(n) % 100).padStart(2, '0');
  return [...new Set([`${geld(x).replace('−', '')}`, `${g},${c}`, `${g}.${c}`, `${String(g).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${c}`])];
}

export function stehtIn(z, w) {
  if (!w) return false;
  const ziffer = (c) => c >= '0' && c <= '9', trenner = (c) => c === '.' || c === ',';
  const zahlVorn = /^\d/.test(w), zahlHinten = /\d$/.test(w);
  for (let i = z.indexOf(w); i >= 0; i = z.indexOf(w, i + 1)) {
    const a = z[i - 1] ?? '', b = z[i - 2] ?? '', c = z[i + w.length] ?? '', d = z[i + w.length + 1] ?? '';
    if (zahlVorn && (ziffer(a) || (trenner(a) && ziffer(b)))) continue;
    if (zahlHinten && (ziffer(c) || (trenner(c) && ziffer(d)))) continue;
    return true;
  }
  return false;
}

const LAENGE = { AT: 20, DE: 22, CH: 21, LI: 21, IT: 27, FR: 27, NL: 18, BE: 16, ES: 24, CZ: 24, SK: 24, HU: 28, SI: 19, HR: 21, PL: 28, GB: 22, LU: 20, IE: 22 };
export const ibanRoh = (iban) => String(iban ?? '').replace(/\s+/g, '').toUpperCase();
export function ibanOk(iban) {
  const s = ibanRoh(iban);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s) || (LAENGE[s.slice(0, 2)] && LAENGE[s.slice(0, 2)] !== s.length)) return false;
  let rest = 0;
  for (const z of s.slice(4) + s.slice(0, 4)) for (const d of /\d/.test(z) ? z : String(z.charCodeAt(0) - 55)) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}
export const ibanSchoen = (iban) => ibanRoh(iban).replace(/(.{4})/g, '$1 ').trim();
