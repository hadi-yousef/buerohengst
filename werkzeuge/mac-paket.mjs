#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { N as ANREDE } from './nutzer.mjs';
import { WURZEL } from './stand.mjs';
import { paketNamen } from './paket-namen.mjs';
import { quelleAusGit } from './paket-quelle.mjs';
import { ende } from './beenden.mjs';

const arg = (n, w = null) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : w; }, hat = (n) => process.argv.includes(`--${n}`);
const ENGINE = JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')), N = paketNamen(ENGINE);
const NODE = arg('node'), SHASUMS = arg('shasums'), OHNE_NOTAR = hat('ohne-notar') || hat('ohne-signatur'), OHNE_SIGNATUR = hat('ohne-signatur');
const PROFIL = process.env.ENGINE_NOTAR_PROFIL || 'engine-notar', ZIEL = arg('ziel', join(WURZEL, 'ausgabe', 'pakete', 'mac'));
const WZ = process.env.ENGINE_PAKET_WERKZEUGE;
const prog = (p) => (WZ && existsSync(join(WZ, p)) ? join(WZ, p) : p);
const T = mkdtempSync(join(tmpdir(), 'mac-paket-'));
let IDENTITAET = '';
const verdeckt = (t) => (IDENTITAET ? String(t).split(IDENTITAET).join('Developer ID Application') : String(t)).replace(/Developer ID (Application|Installer): [^"\n]*?\([A-Z0-9]{6,12}\)/g, 'Developer ID $1');
const stopp = (t, code = 1) => { console.error(`\n✗ ${verdeckt(t)}${code === 1 ? `\nOrdner zum Nachsehen: ${T}` : ''}`); if (code !== 1) rmSync(T, { recursive: true, force: true }); ende(code); };
const lauf = (cmd, a, o = {}) => { const r = spawnSync(prog(cmd), a, { encoding: 'utf8', maxBuffer: 1 << 28, ...o }); if (r.status !== 0 && !o.darfScheitern) stopp(`${cmd} ${a.join(' ')}\n${(r.stdout ?? '') + (r.stderr ?? '') + (r.error?.message ?? '')}`.slice(0, 4000)); return r; };
const schritt = (t) => console.log(`\n── ${t}`);
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');

if (process.platform !== 'darwin' && !WZ) stopp('Mac-Paket nur am Mac', 2);
if (!N.version) stopp('engine.json ohne "version" (z. B. "0.1.0"): ohne Version gibt es kein Paket', 2);
if (!NODE || !existsSync(NODE)) stopp('--node <node-v…-darwin-arm64.tar.gz> fehlt (offizielles Archiv von nodejs.org)', 2);
if (!SHASUMS || !existsSync(SHASUMS)) stopp('--shasums <SHASUMS256.txt> fehlt (von derselben Seite wie das Archiv, zum Prüfen)', 2);
{
  const soll = readFileSync(SHASUMS, 'utf8').split('\n').map((z) => z.trim().split(/\s+/)).find(([, f]) => f === basename(NODE))?.[0];
  if (!soll) stopp(`${basename(NODE)} steht nicht in ${basename(SHASUMS)}`, 2);
  if (sha(NODE) !== soll) stopp(`SHA-256 von ${basename(NODE)} stimmt nicht mit ${basename(SHASUMS)} überein`);
}

schritt('1. Identität (aus dem Schlüsselbund)');
let ID = '-';
if (!OHNE_SIGNATUR) {
  const ids = lauf('security', ['find-identity', '-v', '-p', 'codesigning']).stdout;
  ID = (/"(Developer ID Application: [^"]+)"/.exec(ids) ?? [])[1];
  IDENTITAET = ID ?? '';
  if (!ID) stopp(`keine „Developer ID Application“ im Schlüsselbund: das Zertifikat legt ${ANREDE.wer} an (wartet auf das Zertifikat)`, 2);
  console.log('  Developer ID Application gefunden');
  if (!OHNE_NOTAR && lauf('xcrun', ['notarytool', 'history', '--keychain-profile', PROFIL], { darfScheitern: true }).status !== 0) stopp(`Schlüsselbund-Profil „${PROFIL}“ für die Notarisierung fehlt oder gilt nicht (xcrun notarytool store-credentials, tippt ${ANREDE.wer} selbst)`, 2);
} else console.log('  ohne Signatur (nur zur Probe, nicht zum Weitergeben)');

schritt('2. Engine und Node');
const E = join(T, 'engine');
let commit = null;
if (arg('quelle')) cpSync(arg('quelle'), E, { recursive: true }); else ({ commit } = quelleAusGit(WURZEL, E));
if (!existsSync(join(E, 'server.mjs'))) stopp('Quelle ohne server.mjs');
lauf('tar', ['-xzf', NODE, '-C', T]);
const nodeOrdner = join(T, basename(NODE).replace(/\.tar\.(gz|xz)$/, '')), nodeBin = join(nodeOrdner, 'bin', 'node');
if (!existsSync(nodeBin)) stopp(`bin/node nicht im Archiv ${basename(NODE)}`);
const nodeVersion = lauf(nodeBin, ['--version']).stdout.trim();
console.log(`  Engine ${commit ? `aus Git ${commit.slice(0, 12)}` : `aus ${arg('quelle')}`}, Node ${nodeVersion || '(ohne Versionsangabe)'}`);

schritt('3. Hülle bauen');
const appQuelle = join(WURZEL, 'app');
lauf('swift', ['build', '-c', 'release', '--product', 'Engine'], { cwd: appQuelle, timeout: 900e3 });
const huelle = join(lauf('swift', ['build', '-c', 'release', '--show-bin-path'], { cwd: appQuelle }).stdout.trim(), 'Engine');
const APP = join(T, `${N.name}.app`), C = join(APP, 'Contents');
mkdirSync(join(C, 'MacOS'), { recursive: true }); mkdirSync(join(C, 'Resources', 'node', 'bin'), { recursive: true });
cpSync(huelle, join(C, 'MacOS', 'Engine'));
cpSync(nodeBin, join(C, 'Resources', 'node', 'bin', 'node'));
if (existsSync(join(nodeOrdner, 'LICENSE'))) cpSync(join(nodeOrdner, 'LICENSE'), join(C, 'Resources', 'node', 'LICENSE'));
cpSync(E, join(C, 'Resources', 'engine'), { recursive: true });
let symbol = '';
if (existsSync(join(appQuelle, 'icon.swift'))) {
  const set = join(T, 'AppIcon.iconset'); mkdirSync(set); lauf('swift', [join(appQuelle, 'icon.swift'), join(T, 'icon-1024.png')], { timeout: 300e3 });
  for (const s of [16, 32, 128, 256, 512]) { lauf('sips', ['-z', String(s), String(s), join(T, 'icon-1024.png'), '--out', join(set, `icon_${s}x${s}.png`)]); lauf('sips', ['-z', String(2 * s), String(2 * s), join(T, 'icon-1024.png'), '--out', join(set, `icon_${s}x${s}@2x.png`)]); }
  lauf('iconutil', ['-c', 'icns', set, '-o', join(C, 'Resources', 'AppIcon.icns')]);
  symbol = '\n  <key>CFBundleIconFile</key><string>AppIcon</string>';
}
const xml = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
writeFileSync(join(C, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>${xml(N.name)}</string>
  <key>CFBundleDisplayName</key><string>${xml(N.name)}</string>
  <key>CFBundleIdentifier</key><string>${xml(N.kennung)}</string>
  <key>CFBundleExecutable</key><string>Engine</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${xml(N.version)}</string>
  <key>CFBundleVersion</key><string>${xml(N.version)}</string>${symbol}
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSArchitecturePriority</key><array><string>arm64</string></array>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
`);
const macho = [];
(function gehe(d) { for (const n of readdirSync(d)) { const p = join(d, n), s = statSync(p); if (s.isDirectory()) gehe(p); else if (s.size > 4) { const k = readFileSync(p).subarray(0, 4).toString('hex'); if (['cffaedfe', 'cafebabe', 'feedfacf', 'bebafeca'].includes(k)) macho.push(p.slice(APP.length + 1)); } } })(APP);
if (macho.sort().join(',') !== 'Contents/MacOS/Engine,Contents/Resources/node/bin/node') stopp(`unerwartete Programme im Bundle: ${macho.join(', ')}`);

schritt(`4. Signieren${OHNE_SIGNATUR ? ' (ad hoc)' : ' (Hardened Runtime, Zeitstempel)'}`);
const recht = join(WURZEL, 'app', 'berechtigungen.plist');
if (!existsSync(recht)) stopp('app/berechtigungen.plist fehlt (Berechtigungen für Node: JIT)');
if (OHNE_SIGNATUR) lauf('codesign', ['--force', '--deep', '--sign', '-', APP]);
else {
  lauf('codesign', ['--force', '--options', 'runtime', '--timestamp', '--entitlements', recht, '--sign', ID, join(C, 'Resources', 'node', 'bin', 'node')]);
  lauf('codesign', ['--force', '--options', 'runtime', '--timestamp', '--sign', ID, APP]);
}
lauf('codesign', ['--verify', '--deep', '--strict', '--verbose=2', APP]);
console.log('  ✓ codesign --verify --deep --strict');

const ergebnis = { name: N.name, kennung: N.kennung, version: N.version, gebaut: new Date().toISOString(), node: nodeVersion, commit, signiert: !OHNE_SIGNATUR, notarisiert: false, geheftet: false };
if (!OHNE_NOTAR) {
  schritt('5. Notarisieren und heften');
  const zipNotar = join(T, 'notar.zip');
  lauf('ditto', ['-c', '-k', '--keepParent', APP, zipNotar]);
  const n = lauf('xcrun', ['notarytool', 'submit', zipNotar, '--keychain-profile', PROFIL], { timeout: 900e3 });
  const id = (/id: ([0-9a-f-]{36})/.exec(n.stdout) ?? [])[1]; if (!id) stopp(`keine Einreichungs-Kennung:\n${n.stdout}`);
  console.log(`  eingereicht: ${id}`);
  lauf('xcrun', ['notarytool', 'wait', id, '--keychain-profile', PROFIL, '--timeout', '3h'], { timeout: 11000e3, darfScheitern: true });
  const status = (/status: (.+)/.exec(lauf('xcrun', ['notarytool', 'info', id, '--keychain-profile', PROFIL]).stdout) ?? [])[1]?.trim();
  console.log(`  Einreichung ${id}: ${status ?? '?'}`);
  if (status !== 'Accepted') { console.error(verdeckt(lauf('xcrun', ['notarytool', 'log', id, '--keychain-profile', PROFIL], { darfScheitern: true }).stdout.slice(0, 4000))); stopp('Notarisierung nicht angenommen'); }
  lauf('xcrun', ['stapler', 'staple', APP]); lauf('xcrun', ['stapler', 'validate', APP]);
  Object.assign(ergebnis, { notarisiert: true, einreichung: id, geheftet: true });
}
const sp = lauf('spctl', ['-a', '-vv', '-t', 'exec', APP], { darfScheitern: true });
ergebnis.spctl = `${sp.stderr ?? ''}${sp.stdout ?? ''}`.trim().split('\n').filter(Boolean).map((z) => z.replace(APP, `${N.name}.app`)).filter((z) => !/^origin=/.test(z));
console.log(`  spctl: ${ergebnis.spctl.join(' | ')}`);

schritt('6. Packen');
mkdirSync(ZIEL, { recursive: true });
const zip = join(ZIEL, `${N.ordner}-${N.version}-mac.zip`); rmSync(zip, { force: true });
lauf('ditto', ['-c', '-k', '--keepParent', '--sequesterRsrc', APP, zip]);
Object.assign(ergebnis, { zip: basename(zip), bytes: statSync(zip).size, sha256: sha(zip) });
writeFileSync(`${zip}.sha256`, `${ergebnis.sha256}  ${basename(zip)}\n`);
writeFileSync(join(ZIEL, 'paket.json'), `${JSON.stringify(ergebnis, null, 2)}\n`);
console.log(`  ${zip}\n  ${ergebnis.bytes} Bytes, SHA-256 ${ergebnis.sha256}`);
rmSync(T, { recursive: true, force: true });
console.log('\nFertig.');
