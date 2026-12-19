import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

export function hauptOrdner(wurzel) {
  let d = resolve(wurzel);
  for (let i = 0; i < 40; i++) {
    const g = join(d, '.git');
    if (existsSync(g)) {
      try {
        if (statSync(g).isDirectory()) return null;
        const m = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(g, 'utf8')); if (!m) return null;
        const gitdir = resolve(d, m[1]), zeiger = join(gitdir, 'commondir');
        if (!existsSync(zeiger)) return null;
        const gemeinsam = resolve(gitdir, readFileSync(zeiger, 'utf8').trim());
        return basename(gemeinsam) === '.git' ? join(dirname(gemeinsam), relative(d, resolve(wurzel))) : null;
      } catch { return null; }
    }
    const o = dirname(d); if (o === d) return null; d = o;
  }
  return null;
}
export const UMGEBUNGEN = ['.venv', 'venv', 'node_modules', 'werkzeuge/.venv', '3d/.venv'];
export function fehlendeUmgebungen(wurzel, weitere = []) {
  const h = hauptOrdner(wurzel); if (!h) return [];
  const namen = [...new Set([...UMGEBUNGEN, ...(Array.isArray(weitere) ? weitere.filter((x) => typeof x === 'string' && x) : [])])];
  return namen.filter((n) => existsSync(join(h, n)) && !existsSync(join(wurzel, n))).map((n) => ({ name: n, haupt: join(h, n) }));
}
export function umgebungsPfad(wurzel, rel) {
  const hier = join(wurzel, rel); if (existsSync(hier)) return hier;
  const h = hauptOrdner(wurzel);
  return h && existsSync(join(h, rel)) ? join(h, rel) : hier;
}
