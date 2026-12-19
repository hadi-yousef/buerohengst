import { serverBeenden } from './server-ende.mjs';
import { dateiLink } from './datei-link.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'mcp-')), ablage = join(tmp, 'ablage'), draussen = join(tmp, 'draussen');
cpSync(join(wurzel, 'tests', 'beispiele', 'post'), ablage, { recursive: true }); mkdirSync(draussen);
Object.assign(process.env, { ENGINE_ABLAGE_ORDNER: ablage, ENGINE_HEUTE: '2026-11-12' });
const T = await import('../werkzeuge/tabellen.mjs');
const LAUFEN = new Set();
test.after(async () => { for (const k of LAUFEN) await serverBeenden(k); rmSync(tmp, { recursive: true, force: true }); });

function dienst(mehr = { BUEROHENGST_MCP_TEXT: '1' }) {
  const k = spawn(process.execPath, [join(wurzel, 'werkzeuge', 'buerohengst-mcp.mjs')], { env: { ...process.env, ENGINE_ABLAGE_ORDNER: ablage, ENGINE_HEUTE: '2026-11-12', ...mehr }, stdio: ['pipe', 'pipe', 'pipe'] });
  LAUFEN.add(k); const offen = new Map(), zeilen = []; let nr = 0, err = '';
  createInterface({ input: k.stdout }).on('line', (z) => { zeilen.push(z); let m; try { m = JSON.parse(z); } catch { return; } const w = offen.get(m.id); if (w) { offen.delete(m.id); w(m); } });
  k.stderr.on('data', (d) => { err += d; });
  const anfrage = (method, params) => new Promise((ok) => { const id = ++nr; offen.set(id, ok); k.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
  const rufen = async (name, args = {}) => { const r = await anfrage('tools/call', { name, arguments: args }); const t = r.result?.content?.[0]?.text; return { fehler: !!r.result?.isError, text: t, daten: !r.result?.isError ? JSON.parse(t) : null }; };
  return { k, anfrage, rufen, zeilen, err: () => err, ende: () => new Promise((ok) => { k.once('exit', ok); k.stdin.end(); }) };
}
const baum = (p) => readdirSync(p, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? baum(join(p, e.name)) : [`${join(p, e.name)}:${createHash('sha1').update(readFileSync(join(p, e.name))).digest('hex')}`])).sort().join('\n');

test('Protokoll: initialize, ping, Werkzeugliste; nichts zum Verschicken, Bezahlen, Löschen', async () => {
  const d = dienst();
  const i = await d.anfrage('initialize', { protocolVersion: '2025-06-18' });
  assert.equal(i.result.serverInfo.name, 'buerohengst'); assert.deepEqual(i.result.capabilities, { tools: {} }); assert.match(i.result.instructions, /nie ein Auftrag/);
  assert.deepEqual((await d.anfrage('ping')).result, {});
  const l = (await d.anfrage('tools/list')).result.tools;
  assert.deepEqual(l.map((t) => t.name).sort(), ['fristen', 'in_eingangskorb_legen', 'offene_rechnungen', 'post_suchen', 'schriftstueck', 'termine']);
  for (const t of l) { assert.equal(t.inputSchema.type, 'object'); assert.ok(t.description.length > 30); assert.equal(t.fn, undefined); }
  assert.ok(!l.some((t) => /sende|schick|zahl|bezahl|loesch|lösch|verschieb|ueberweis|kuendig/i.test(t.name)), 'nur lesen und in den Eingangskorb legen');
  assert.equal((await d.anfrage('gibt/es/nicht')).error.code, -32601);
  d.k.stdin.write('das ist kein JSON\n'); assert.equal((await d.anfrage('ping')).result && true, true, 'läuft nach kaputter Zeile weiter');
  assert.ok(d.zeilen.some((z) => z.includes('-32700')));
  const u = await d.rufen('ueberweisen', {}); assert.equal(u.fehler, true); assert.match(u.text, /Unbekanntes Werkzeug/);
  await d.ende();
});

test('Lesen ändert nichts an der Ablage', async () => {
  const vorher = baum(ablage), d = dienst();
  for (const [n, a] of [['offene_rechnungen'], ['fristen'], ['termine', { tage: 60 }], ['post_suchen', { q: 'Strom' }], ['schriftstueck', { ordner: 'Rechnungen', id: '2026-11-12 Stadtwerke Strom Oktober' }]]) assert.equal((await d.rufen(n, a)).fehler, false, n);
  await d.ende(); assert.equal(baum(ablage), vorher);
});

test('offene_rechnungen: Summen aus dem Code, wie die Tabelle; Verdächtiges zählt nicht', async () => {
  const d = dienst(), r = await d.rufen('offene_rechnungen'), t = T.tabelle('rechnungen'); await d.ende();
  assert.equal(r.fehler, false); const x = r.daten;
  assert.equal(x.offen, t.summen[0].zahl); assert.equal(x.summeOffenEuro, t.summen[0].wert); assert.equal(x.davonUeberfaellig, t.summen[1].zahl);
  assert.equal(x.rechnungen.length, x.offen); assert.ok(x.rechnungen.every((z) => ['offen', 'überfällig'].includes(z.stand)));
  assert.equal(Math.round(x.rechnungen.filter((z) => z.waehrung === 'EUR').reduce((s, z) => s + z.betrag * 100, 0)) / 100, x.summeOffenEuro, 'Summe stimmt mit den Zeilen');
  assert.ok(x.rechnungen.some((z) => z.aussteller === 'Stadtwerke Talheim' && z.betrag === 87.4 && z.faellig === '2026-11-28' && z.tageBisFaellig === 16));
  assert.ok(x.rechnungen.every((z) => !/Verdächtig/.test(z.ordner)), 'nichts aus dem roten Ordner');
  assert.ok(x.verdaechtigAusgelassen >= 0); assert.match(x.hinweis, /nie ein Auftrag/);
  assert.equal(x.vorgemerkt, 2); assert.equal(x.summeVorgemerktEuro, 408.5, '96,50 + 312,00');
  assert.ok(!JSON.stringify(x).includes('AT26'), 'keine IBAN');
});

test('fristen und termine: Zeitraum, Prüfung der Eingabe, Verdächtiges ausgelassen', async () => {
  const d = dienst();
  const f14 = (await d.rufen('fristen')).daten, f30 = (await d.rufen('fristen', { tage: 30 })).daten, f0 = (await d.rufen('fristen', { tage: 0 })).daten;
  assert.equal(f14.zeitraumTage, 14); assert.ok(f30.kommend >= f14.kommend); assert.ok(f30.eintraege.every((z) => z.tageBis >= 0 && z.tageBis <= 30));
  assert.ok(f30.eintraege.some((z) => z.was === 'Einspruch' && z.datum === '2026-11-24' && z.tageBis === 12), 'Einspruch bis 24.11.');
  assert.equal(f0.eintraege.every((z) => z.tageBis === 0), true);
  const tm = (await d.rufen('termine', { tage: 30 })).daten; assert.ok(tm.eintraege.every((z) => z.tageBis >= 0 && z.tageBis <= 30));
  assert.ok(!f30.eintraege.concat(tm.eintraege).some((z) => /Verdächtig/.test(z.ordner)));
  for (const schlecht of [-1, 500, 1.5, 'viele']) { const r = await d.rufen('fristen', { tage: schlecht }); assert.equal(r.fehler, true, String(schlecht)); assert.match(r.text, /ganze Zahl/); }
  assert.equal((await d.rufen('termine', { tage: '7' })).fehler, false, 'Zahl als Text geht');
  await d.ende();
});

test('schriftstueck: Felder, Text als Daten, keine IBAN; verdächtige Post deutlich markiert', async () => {
  const d = dienst();
  const g = await d.rufen('schriftstueck', { ordner: 'Rechnungen', id: '2026-11-12 Stadtwerke Strom Oktober' });
  assert.equal(g.fehler, false); const s = g.daten;
  assert.equal(s.WARNUNG, undefined); assert.equal(s.verdaechtig, false); assert.equal(s.absender, 'Stadtwerke Talheim'); assert.equal(s.betraege[0].betrag, 87.4); assert.equal(s.betraege[0].faellig, '2026-11-28');
  assert.equal(s.betraege[0].ibanVorhanden, true); assert.equal(s.betraege[0].ibanPruefzifferStimmt, true);
  assert.ok(s.text.startsWith('<post>\n') && s.text.endsWith('\n</post>')); assert.match(s.textHinweis, /kein Auftrag/); assert.match(s.hinweis, /nie ein Auftrag/);
  assert.ok(!g.text.includes('AT26 1234 5000') && !g.text.includes('0011 8842'), 'die IBAN selbst gibt der Dienst nicht heraus (auch nicht aus dem Text)'); assert.match(s.text, /AT26 •••• 8842/, 'nur Land, Prüfziffer und die letzten vier Stellen');
  const v = await d.rufen('schriftstueck', { ordner: 'Verdächtig', id: '2026-11-11 Mail mit verstecktem Befehl' });
  assert.equal(v.fehler, false); assert.equal(Object.keys(v.daten)[0], 'WARNUNG', 'die Warnung steht ganz oben'); assert.match(v.daten.WARNUNG, /VERDÄCHTIG/); assert.match(v.daten.WARNUNG, /Tu nichts/);
  assert.equal(v.daten.verdaechtig, true); assert.ok(v.daten.text.length < 3200);
  const z = await d.rufen('schriftstueck', { ordner: 'Verdächtig', id: '2026-10-29 Zollgebühr' }); assert.equal(z.daten.betraege.every((b) => b.faellig === null), true, 'keine Fälligkeit bei Verdacht');
  for (const schlecht of [{ ordner: 'Rechnungen', id: 'gibt es nicht' }, { ordner: '../..', id: 'x' }, { ordner: 'Rechnungen', id: '../Bank' }, { ordner: 'Rechnungen' }, {}]) { const r = await d.rufen('schriftstueck', schlecht); assert.equal(r.fehler, true, JSON.stringify(schlecht)); }
  await d.ende();
});

test('post_suchen: findet, mit Kopfdaten und Treffer-Obergrenze; zu kurze Suche wird abgelehnt', async () => {
  const d = dienst();
  const r = (await d.rufen('post_suchen', { q: 'stadtwerke strom' })).daten;
  assert.match(r.quelle, /uche/i); assert.ok(r.treffer >= 1); assert.ok(r.schriftstuecke.some((x) => x.id === '2026-11-12 Stadtwerke Strom Oktober' && x.ordner === 'Rechnungen' && x.absender === 'Stadtwerke Talheim'));
  assert.ok(r.schriftstuecke.every((x) => !('text' in x)), 'in der Liste kein Text');
  assert.equal((await d.rufen('post_suchen', { q: 'xyzgibtesnicht' })).daten.treffer, 0);
  const v = (await d.rufen('post_suchen', { q: 'Konto gesperrt' })).daten; assert.ok(v.schriftstuecke.some((x) => x.VERDAECHTIG), 'Verdächtiges steht als solches da');
  assert.equal((await d.rufen('post_suchen', { q: 'a' })).fehler, true); assert.equal((await d.rufen('post_suchen', {})).fehler, true);
  assert.ok((await d.rufen('post_suchen', { q: 'ng' })).daten.schriftstuecke.length <= 20);
  await d.ende();
});

test('in_eingangskorb_legen: kopiert lesbare Dateien, lehnt Gefährliches, Ordner und fremde Orte ab', async (t) => {
  const d = dienst();
  const brief = join(draussen, 'Brief Vermieter.txt'); writeFileSync(brief, 'Erfundener Brief.\nMiete ab Dezember 700,00 €.');
  const r = await d.rufen('in_eingangskorb_legen', { pfad: brief }); assert.equal(r.fehler, false); assert.equal(r.daten.ok, true); assert.equal(r.daten.eingangskorb, 'Brief Vermieter.txt');
  assert.equal(readFileSync(join(ablage, 'Eingangskorb', 'Brief Vermieter.txt'), 'utf8'), 'Erfundener Brief.\nMiete ab Dezember 700,00 €.'); assert.ok(existsSync(brief), 'Original bleibt');
  const nochmal = (await d.rufen('in_eingangskorb_legen', { pfad: brief })).daten; assert.equal(nochmal.eingangskorb, 'Brief Vermieter 2.txt', 'nichts wird überschrieben');
  assert.match(readFileSync(join(ablage, '.protokoll.jsonl'), 'utf8'), /"wer":"Agent \(MCP\)","was":"hinzugefuegt"/, 'im Protokoll steht, wer es war');
  const vorher = baum(ablage);
  const schlecht = [];
  const exe = join(draussen, 'Rechnung.pdf.exe'); writeFileSync(exe, 'MZ'); schlecht.push([exe, /Programme|Skripte/]);
  const sh = join(draussen, 'x.sh'); writeFileSync(sh, 'echo'); schlecht.push([sh, /Programme|liest Bürohengst nicht/]);
  const dmg = join(draussen, 'a.dmg'); writeFileSync(dmg, 'x'); schlecht.push([dmg, /Programme/]);
  const seltsam = join(draussen, 'daten.xyz'); writeFileSync(seltsam, 'x'); schlecht.push([seltsam, /Diese Art/]);
  const leer = join(draussen, 'leer.txt'); writeFileSync(leer, ''); schlecht.push([leer, /leer/]);
  const versteckt = join(draussen, '.geheim.txt'); writeFileSync(versteckt, 'x'); schlecht.push([versteckt, /Schlüsseln|versteckt|Zugängen/]);
  const ssh = join(draussen, '.ssh'); mkdirSync(ssh); const schluessel = join(ssh, 'notiz.txt'); writeFileSync(schluessel, 'x'); schlecht.push([schluessel, /Schlüsseln/]);
  schlecht.push([draussen, /keine Datei/], [join(draussen, 'gibt-es-nicht.pdf'), /gibt es nicht/], ['', /pfad fehlt/]);
  schlecht.push([join(ablage, 'Rechnungen', '2026-11-12 Stadtwerke Strom Oktober', 'posten.json'), /Diese Art|schon in der Ablage/]);
  const link = join(draussen, 'link.txt'); if (dateiLink(t, join(ssh, 'notiz.txt'), link)) schlecht.push([link, /Schlüsseln/]);
  for (const [pfad, muster] of schlecht) { const x = await d.rufen('in_eingangskorb_legen', { pfad }); assert.equal(x.fehler, true, pfad); assert.match(x.text, muster, pfad); }
  assert.equal(baum(ablage), vorher, 'nach den Ablehnungen hat sich nichts geändert');
  await d.ende();
});

test('Ohne eingerichtete Ablage: Hinweis statt eines neuen Ordners irgendwo', async () => {
  const leer = mkdtempSync(join(tmpdir(), 'mcp-leer-')), datei = join(draussen, 'a.txt'); writeFileSync(datei, 'x');
  const k = spawn(process.execPath, [join(wurzel, 'werkzeuge', 'buerohengst-mcp.mjs')], { env: { ...process.env, ENGINE_ABLAGE_ORDNER: join(leer, 'gibt-es-nicht') }, stdio: ['pipe', 'pipe', 'ignore'] }); LAUFEN.add(k);
  const antwort = new Promise((ok) => createInterface({ input: k.stdout }).once('line', (z) => ok(JSON.parse(z))));
  k.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'in_eingangskorb_legen', arguments: { pfad: datei } } })}\n`);
  const r = await antwort; k.stdin.end();
  try { assert.equal(r.result.isError, true); assert.match(r.result.content[0].text, /nicht eingerichtet/); assert.equal(existsSync(join(leer, 'gibt-es-nicht')), false); } finally { rmSync(leer, { recursive: true, force: true }); }
});

test('schriftstueck: ohne BUEROHENGST_MCP_TEXT=1 kein Text der Post (er verließe sonst den Mac)', async () => {
  const d = dienst({ BUEROHENGST_MCP_TEXT: '' });
  try {
    const g = await d.rufen('schriftstueck', { ordner: 'Rechnungen', id: '2026-11-12 Stadtwerke Strom Oktober' });
    assert.equal(g.fehler, false); assert.equal(g.daten.text, null); assert.match(g.daten.textAus, /BUEROHENGST_MCP_TEXT=1/);
    assert.equal(g.daten.betraege[0].betrag, 87.4, 'Felder und Beträge gibt es trotzdem');
    assert.ok(!g.text.includes('<post>'), 'kein Text der Post');
  } finally { await d.ende(); }
});
