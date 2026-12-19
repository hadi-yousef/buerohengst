import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), engine = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8'));
export const beispiele = existsSync(join(wurzel, 'beispiele')) ? join(wurzel, 'beispiele') : join(wurzel, 'tests', 'beispiele');
export const mit3dRender = engine.bereiche?.some((b) => b.id === 'render') ?? false;
const bereiche = engine.bereiche ?? [];
export const mitLager = bereiche.some((b) => b.id === 'lager'), mitAssets = bereiche.some((b) => b.id === 'assets');
export const erster = bereiche[0], zweiter = bereiche.find((b) => b.id !== erster?.id);
export const vorgabe = { modell: engine.agent?.modell, denken: engine.agent?.denken ?? '' };
