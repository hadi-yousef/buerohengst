import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WURZEL } from './stand.mjs';
import { serverBeenden } from '../tests/server-ende.mjs';

const a = process.argv.slice(2), port = a.includes('--port') ? a[a.indexOf('--port') + 1] : '3150';
const tmp = mkdtempSync(join(tmpdir(), 'engine-demo-')), jetzt = Date.now(), iso = (vorMin) => new Date(jetzt - vorMin * 60e3).toISOString();


const beispiele = existsSync(join(WURZEL, 'beispiele')) ? join(WURZEL, 'beispiele') : join(WURZEL, 'tests', 'beispiele');


if (existsSync(join(beispiele, 'aufnahmen'))) cpSync(join(beispiele, 'aufnahmen'), join(tmp, 'aufnahmen'), { recursive: true }); else mkdirSync(join(tmp, 'aufnahmen'));
if (existsSync(join(beispiele, 'post'))) cpSync(join(beispiele, 'post'), join(tmp, 'ablage'), { recursive: true, preserveTimestamps: true }); else mkdirSync(join(tmp, 'ablage'));
const mitBuerohengst = a.includes('--buerohengst');
if (mitBuerohengst && existsSync(join(beispiele, 'dokumente'))) for (const f of readdirSync(join(beispiele, 'dokumente')).filter((x) => !/^(bau\.mjs|erwartet\.json)$/.test(x))) cpSync(join(beispiele, 'dokumente', f), join(tmp, 'ablage', 'Eingangskorb', f));
process.env.ENGINE_LERNEN_ORDNER = join(tmp, 'lernen');
process.env.ENGINE_NOTIZBUECHER_ORDNER = join(tmp, 'lernen', 'notizbuecher');
process.env.ENGINE_AUFBAU_ORDNER = join(tmp, 'aufbauten');
process.env.ENGINE_FRAGEN_ORDNER = join(tmp, 'fragen');
process.env.ENGINE_DATEN = join(tmp, 'daten');
process.env.ENGINE_PAPIERKORB = join(tmp, 'korb');
const N = await import('./notizbuecher.mjs');
N.buchNeu('Ideen'); N.buchNeu('Werkstatt'); N.buchNeu('Noch leer');
N.notizSchreiben('ideen', null, '## Eine ruhigere Werkstatt\n\nErfundene Beispielnotiz.\n\n- [x] Fragen sammeln\n- [ ] Nächsten Versuch beschreiben', { basis: null, kennungWunsch: 'werkstatt' });
N.notizSchreiben('ideen', null, '## Material für den nächsten Aufbau\n\nHier passen Bilder, Tabellen und Gedanken hinein.', { basis: null, kennungWunsch: 'material' });
N.notizSchreiben('werkstatt', null, '## Prüfprotokoll\n\n| Schritt | Stand |\n| --- | --- |\n| Aufbau ansehen | offen |\n| Ergebnis festhalten | offen |', { basis: null, kennungWunsch: 'pruefung' });
const s = spawn(process.execPath, [join(WURZEL, 'server.mjs')], { cwd: WURZEL, stdio: 'inherit', env: { ...process.env, PORT: port, ENGINE_AUSWEIS_ORDNER: join(tmp, 'ausweise'), ENGINE_SCHLUESSEL_ORDNER: join(tmp, 'schluessel'), ENGINE_STAND_ORDNER: join(tmp, 'werkstatt'), ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'), ENGINE_BEISPIELE_ORDNER: beispiele, ENGINE_ABLAGE_ORDNER: join(tmp, 'ablage'), ENGINE_DOWNLOADS_ORDNER: join(tmp, 'downloads'), ENGINE_NICHT_OEFFNEN: '1', ENGINE_HEUTE: process.env.ENGINE_HEUTE || '2026-11-12', ...(mitBuerohengst ? { ENGINE_BUEROHENGST: 'an', ENGINE_MODELL_ECHT: '1', ENGINE_BUEROHENGST_ORDNER: join(tmp, 'buerohengst') } : {}), AUFNAHMEN_ORDNER: join(tmp, 'aufnahmen'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), } });
let endet = false;
const weg = async () => { if (endet) return; endet = true; await serverBeenden(s); rmSync(tmp, { recursive: true, force: true }); };
process.on('SIGINT', weg); process.on('SIGTERM', weg); s.on('exit', weg);
