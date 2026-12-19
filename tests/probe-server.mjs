import { mitHuelle } from './fenster-kopf.mjs';
import { readFileSync } from 'node:fs';
import { probeUmgebung } from '../werkzeuge/check-erweiterungen.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
export async function probeServer(tmp, zusatz = {}) {
  const port = await freierPort(), basis = `http://localhost:${port}`;
  const { pflicht } = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8'));
  const env = { ...process.env, ...probeUmgebung(tmp, port, wurzel, pflicht.probeUmgebung),
    ENGINE_HEUTE: '2026-11-12', ...zusatz };
  const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env });
  for (let i = 0; i < 100; i++) { try { await fetch(`${basis}/api/engine`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  return { port, basis, server };
}
