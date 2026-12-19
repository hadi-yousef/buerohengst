import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fremdeUmgebung, istMac, laufen, mitnehmen, mitVorgabe } from './plattform.mjs';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const QUELLE = join(WURZEL, 'werkzeuge', 'helfer.swift');
const BIN_ORDNER = join(process.env.ENGINE_DATEN ? resolve(process.env.ENGINE_DATEN) : WURZEL, 'ausgabe', 'bin');
const PROGRAMM = join(BIN_ORDNER, 'buerohengst-helfer');
const SHA_DATEI = `${PROGRAMM}.sha`;

const LEERLAUF_MS = 60000;
const LAUF_MS = 30000;

const sha = (daten) => createHash('sha256').update(daten).digest('hex');

let bauen = null;
async function swiftcFinden() {
  if (existsSync('/usr/bin/swiftc')) return { prog: '/usr/bin/swiftc', vorne: [] };
  const pfad = (await laufen('/usr/bin/xcrun', ['--find', 'swiftc'], { ms: 20000 }))?.trim();
  const sdk = (await laufen('/usr/bin/xcrun', ['--show-sdk-path'], { ms: 20000 }))?.trim();
  if (!pfad || !existsSync(pfad)) throw new Error('swiftc nicht gefunden (Xcode oder Command Line Tools installieren)');
  return { prog: pfad, vorne: sdk ? ['-sdk', sdk] : [] };
}
function uebersetzen({ prog, vorne }, ziel) {
  return new Promise((ok, fehl) => {
    const k = spawn(prog, [...vorne, '-O', QUELLE, '-o', ziel], mitVorgabe({ stdio: ['ignore', 'ignore', 'pipe'], env: fremdeUmgebung() }));
    let err = '';
    k.stderr.setEncoding('utf8').on('data', (d) => { if (err.length < 20000) err += d; });
    k.on('error', (e) => fehl(new Error(`swiftc nicht startbar: ${e.message}`)));
    k.on('close', (code) => code === 0 ? ok() : fehl(new Error(`Helfer bauen gescheitert (swiftc Exit ${code}):\n${err.split('\n').slice(0, 12).join('\n')}`)));
  });
}
async function helferBauen() {
  const quelleSha = sha(readFileSync(QUELLE));
  let gespeichert = null; try { gespeichert = readFileSync(SHA_DATEI, 'utf8').trim(); } catch { }
  if (gespeichert === quelleSha && existsSync(PROGRAMM)) return PROGRAMM;
  mkdirSync(BIN_ORDNER, { recursive: true });
  const zwischen = join(BIN_ORDNER, `buerohengst-helfer.bau-${process.pid}`);
  await uebersetzen(await swiftcFinden(), zwischen);
  renameSync(zwischen, PROGRAMM);
  writeFileSync(SHA_DATEI, quelleSha + '\n');
  return PROGRAMM;
}
export async function helferPfad() {
  if (process.env.ENGINE_HELFER) return process.env.ENGINE_HELFER;
  if (!istMac) return null;
  bauen ??= helferBauen().catch((e) => { bauen = null; throw e; });
  return bauen;
}

async function helferLauf(args, stdin = null, ms = LAUF_MS) {
  const pfad = await helferPfad();
  if (!pfad) throw new Error('Der Mac-Helfer gibt es nur am Mac');
  return new Promise((ok, fehl) => {
    const k = spawn(pfad, args, mitVorgabe({ stdio: ['pipe', 'pipe', 'pipe'], env: fremdeUmgebung() }));
    const aus = []; let err = '', fertig = false;
    const ende = (f) => { if (fertig) return; fertig = true; clearTimeout(uhr); f(); };
    const uhr = setTimeout(() => { try { k.kill('SIGKILL'); } catch { } ende(() => fehl(new Error('Helfer: Zeitlimit'))); }, ms);
    k.stdout.on('data', (d) => aus.push(d));
    k.stderr.setEncoding('utf8').on('data', (d) => { if (err.length < 2000) err += d; });
    k.on('error', (e) => ende(() => fehl(new Error(`Helfer nicht startbar: ${e.message}`))));
    k.on('close', (code) => ende(() => ok({ code, out: Buffer.concat(aus), err: err.trim() })));
    k.stdin.on('error', () => { });
    k.stdin.end(stdin ?? undefined);
  });
}

let arbeiter = null;
let leerlaufUhr = null;
const warteschlange = [];
let beschaeftigt = false;

function arbeiterStoppen(a) {
  if (!a) return;
  if (arbeiter === a) arbeiter = null;
  try { a.kind.stdin.end(); } catch { }
  setTimeout(() => { try { if (a.kind.exitCode === null && a.kind.signalCode === null) a.kind.kill('SIGKILL'); } catch { } }, 2000).unref();
}
async function arbeiterHolen() {
  if (arbeiter) return arbeiter;
  const pfad = await helferPfad();
  if (!pfad) throw new Error('Texterkennung gibt es nur am Mac');
  if (arbeiter) return arbeiter;
  const kind = mitnehmen(spawn(pfad, ['ocr'], mitVorgabe({ stdio: ['pipe', 'pipe', 'pipe'], env: fremdeUmgebung() })));
  const a = { kind, puffer: '', fehlertext: '', aktuell: null };
  const abbruch = (text) => { const l = a.aktuell; a.aktuell = null; if (arbeiter === a) arbeiter = null; l?.fehl(new Error(text)); };
  kind.stdout.setEncoding('utf8').on('data', (d) => {
    a.puffer += d;
    let i;
    while ((i = a.puffer.indexOf('\n')) >= 0) {
      const zeile = a.puffer.slice(0, i); a.puffer = a.puffer.slice(i + 1);
      const l = a.aktuell; a.aktuell = null;
      if (!l || !zeile.trim()) continue;
      try {
        const j = JSON.parse(zeile);
        if (j.fehler) l.fehl(new Error(j.fehler)); else l.ok({ text: j.text, zeilen: j.zeilen, breite: j.breite, hoehe: j.hoehe });
      } catch { l.fehl(new Error('Helfer lieferte keine lesbare Antwort')); }
    }
  });
  kind.stderr.setEncoding('utf8').on('data', (d) => { if (a.fehlertext.length < 2000) a.fehlertext += d; });
  kind.on('error', (e) => abbruch(`Helfer nicht startbar: ${e.message}`));
  kind.on('exit', (code, signal) => abbruch(`Helfer abgestürzt (${signal ?? `Exit ${code}`})${a.fehlertext.trim() ? `: ${a.fehlertext.trim().split('\n')[0]}` : ''}`));
  arbeiter = a;
  return a;
}
async function eineAnfrage({ bildPfad, ms }) {
  clearTimeout(leerlaufUhr);
  try {
    const a = await arbeiterHolen();
    return await new Promise((ok, fehl) => {
      const uhr = setTimeout(() => { a.aktuell = null; arbeiterStoppen(a); try { a.kind.kill('SIGKILL'); } catch { } fehl(new Error(`Texterkennung: Zeitlimit (${ms} ms)`)); }, ms);
      a.aktuell = { ok: (v) => { clearTimeout(uhr); ok(v); }, fehl: (e) => { clearTimeout(uhr); fehl(e); } };
      a.kind.stdin.write(JSON.stringify({ pfad: resolve(bildPfad) }) + '\n', (e) => { if (e) a.aktuell?.fehl(new Error('Helfer nicht erreichbar')); });
    });
  } finally {
    leerlaufUhr = setTimeout(() => { if (!beschaeftigt && arbeiter) arbeiterStoppen(arbeiter); }, LEERLAUF_MS);
    leerlaufUhr.unref();
  }
}
async function weiter() {
  if (beschaeftigt || !warteschlange.length) return;
  beschaeftigt = true;
  const a = warteschlange.shift();
  try { a.ok(await eineAnfrage(a)); } catch (e) { a.fehl(e); } finally { beschaeftigt = false; weiter(); }
}
export function textErkennen(bildPfad, { ms = 120000 } = {}) {
  return new Promise((ok, fehl) => { warteschlange.push({ bildPfad, ms, ok, fehl }); weiter(); });
}
export function erkennungBeenden() { clearTimeout(leerlaufUhr); arbeiterStoppen(arbeiter); }
export const erkennungLaeuft = () => !!arbeiter && arbeiter.kind.exitCode === null && arbeiter.kind.signalCode === null;

export async function bildTextProbe(ziel, breite, hoehe, text) {
  const r = await helferLauf(['probe-bild', ziel, String(breite), String(hoehe), text], null, 60000);
  if (r.code !== 0) throw new Error(`Probebild gescheitert${hinweis(r)}`);
}
