export function falten(s) {
  let r = '';
  for (const z of String(s ?? '')) { const f = z.toLowerCase().normalize('NFD').replace(/\p{M}/gu, ''); r += f.length === z.length ? f : z; }
  return r;
}
export function stamm(w) {
  const f = falten(w);
  for (const e of ['ern', 'en', 'er', 'es', 'e', 'n', 's']) if (f.endsWith(e) && f.length - e.length >= 4) return f.slice(0, -e.length);
  return f;
}
export const woerter = (s) => falten(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
export const VOR = '(?<![\\p{L}\\p{N}])', NACH = '(?![\\p{L}\\p{N}])';
const maske = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const wortMuster = (staemme) => new RegExp(`${VOR}(?:${staemme.map(maske).join('|')})[\\p{L}\\p{N}]*`, 'gu');
export const staemmeVon = (worte) => (worte ?? []).flatMap((w) => woerter(w)).map(stamm).filter((s) => s.length >= 2);
export function markenIn(text, re) {
  const ft = falten(text), aus = []; re.lastIndex = 0; let m;
  while ((m = re.exec(ft))) { aus.push([m.index, m.index + m[0].length]); if (!m[0].length) re.lastIndex++; }
  return aus;
}
