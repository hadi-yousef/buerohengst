export function nutzerName(n) { return typeof n === 'string' ? n.replace(/\s+/g, ' ').trim().slice(0, 40) : ''; }
export function anrede(name) {
  const n = nutzerName(name);
  if (!n) return { name: '', Wer: 'Der Nutzer', wer: 'der Nutzer', wem: 'dem Nutzer', wen: 'den Nutzer', von: 'vom Nutzer', kurz: 'Nutzer', nach: 'des Nutzers',
    gen: (sache, artikel) => `${artikel} ${sache} des Nutzers`, vonGen: (sache) => `der ${sache} des Nutzers`, du: (mit, ohne) => ohne };
  const s = /[sßxz]$/i.test(n) ? `${n}’` : `${n}s`;
  return { name: n, Wer: n, wer: n, wem: n, wen: n, von: `von ${n}`, kurz: n, nach: s,
    gen: (sache) => `${s} ${sache}`, vonGen: (sache) => `von ${s} ${sache}`, du: (mit) => mit.replaceAll('{s}', s).replaceAll('{}', n) };
}
export const N = new Proxy({}, { get: (_, k) => anrede(globalThis.document?.documentElement?.dataset?.nutzer ?? '')[k] });
