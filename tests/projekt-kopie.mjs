import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const NIE = /^(ausgabe|\.build|build|dist|lager|assets|lernen|app\/\.build|app\/build)(\/|$)|(^|\/)(node_modules|\.git|\.venv|venv|__pycache__|\.DS_Store)(\/|$)/;
const OHNE_TESTS = /^tests\/.*\.test\.mjs$/;

export function projektDateien(wurzel) {
  const g = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: wurzel, encoding: 'utf8' });
  if (g.status === 0) return g.stdout.split('\0').filter(Boolean).filter((f) => existsSync(join(wurzel, f)));
  const aus = [], gehe = (d) => {
    for (const n of readdirSync(join(wurzel, d), { withFileTypes: true })) {
      const r = d ? `${d}/${n.name}` : n.name;
      if (NIE.test(r)) continue;
      if (n.isDirectory()) gehe(r); else if (n.isFile()) aus.push(r);
    }
  };
  gehe(''); return aus;
}

export function projektKopie(wurzel, ziel, { ohne } = {}) {
  let n = 0;
  for (const f of projektDateien(wurzel)) {
    if (OHNE_TESTS.test(f) || NIE.test(f) || (ohne && ohne.test(f))) continue;
    const q = join(wurzel, f); if (!statSync(q).isFile()) continue;
    mkdirSync(dirname(join(ziel, f)), { recursive: true }); cpSync(q, join(ziel, f)); n++;
  }
  return n;
}

