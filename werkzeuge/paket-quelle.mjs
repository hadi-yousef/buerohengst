import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const IMMER_OHNE = ['app', 'tests', 'docs', 'ausgabe', 'public/uebergang.js', 'windows/huelle.cs', 'windows/installer.iss', 'windows/bauen.ps1', 'windows/probe.ps1', 'windows/werkzeuge.json'];

export function quelleAusGit(wurzel, ziel, { ohne = [] } = {}) {
  const git = (a, o = {}) => spawnSync('git', a, { cwd: wurzel, maxBuffer: 1 << 30, ...o });
  const commit = git(['rev-parse', 'HEAD'], { encoding: 'utf8' });
  if (commit.status !== 0) throw new Error(`kein Git-Stand in ${wurzel}: ${String(commit.stderr).trim()}`);
  const prefix = git(['rev-parse', '--show-prefix'], { encoding: 'utf8' }).stdout.trim();
  const oben = git(['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout.trim();
  const tar = git(['archive', '--format=tar', `HEAD:${prefix}`], { cwd: oben });
  if (tar.status !== 0) throw new Error(`git archive: ${String(tar.stderr).trim()}`);
  mkdirSync(ziel, { recursive: true });
  const x = spawnSync('tar', ['-x', '-f', '-', '-C', ziel], { input: tar.stdout, maxBuffer: 1 << 30 });
  if (x.status !== 0) throw new Error(`tar: ${String(x.stderr).trim()}`);
  let eigene = []; try { eigene = JSON.parse(readFileSync(join(ziel, 'engine.json'), 'utf8')).paket?.ohne ?? []; } catch { }
  for (const p of [...IMMER_OHNE, ...eigene, ...ohne]) if (typeof p === 'string' && p && !p.includes('..') && existsSync(join(ziel, p))) rmSync(join(ziel, p), { recursive: true, force: true });
  return { commit: commit.stdout.trim() };
}
