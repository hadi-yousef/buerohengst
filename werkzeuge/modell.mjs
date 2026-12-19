import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, renameSync } from 'node:fs';
import { request as httpAnfrage } from 'node:http';
import { request as httpsAnfrage } from 'node:https';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { DATEN, WURZEL } from './stand.mjs';
import { baumBeenden, fremdeUmgebung, mitnehmen, speicherGB } from './plattform.mjs';
import { umgebungsPfad } from './arbeitskopie.mjs';

const engineJson = () => { try { return JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')); } catch { return {}; } };
export const RUHE_MS = Number(process.env.ENGINE_MODELL_RUHE_MS) || 5 * 60_000;
const START_MS = 180_000, ANFRAGE_MS = 240_000;
const BEDARF_GB = 9.5;
const ENGINE_NAME = 'Bürohengst';
function holen(adresse, { method = 'GET', headers = {}, body, signal } = {}) {
  return new Promise((ok, nein) => {
    const u = new URL(adresse), anfrage = u.protocol === 'https:' ? httpsAnfrage : httpAnfrage;
    const q = anfrage(u, { method, headers: { ...headers, connection: 'close' }, agent: false, signal }, (r) => {
      const text = async () => { let t = ''; for await (const c of r) t += c; return t; };
      ok({ ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, body: r, text, json: async () => JSON.parse(await text()) });
    });
    q.on('error', nein);
    q.end(body == null ? undefined : Buffer.from(body));
  });
}

export function modellEinstellung() {
  const g = engineJson().buerohengst ?? {};
  const m = g.modell ? String(g.modell).replace(/^~(?=\/|$)/, homedir()) : null;
  const pfad = m ? (isAbsolute(m) ? m : join(WURZEL, m)) : join(WURZEL, 'modelle', 'lmstudio-community', 'gemma-4-12B-it-MLX-4bit');
  const adresse = process.env.ENGINE_MODELL_ADRESSE || g.adresse || null;
  return { name: g.modellName ?? 'Gemma 4 12B', pfad, adresse: adresse ? String(adresse).replace(/\/+$/, '') : null, modellId: process.env.ENGINE_MODELL_ID || g.modellId || 'default_model',
    python: umgebungsPfad(WURZEL, join('.venv', 'bin', 'python')) };
}

export function vorlageMitRuhe(pfad) {
  let t; try { t = readFileSync(join(pfad, 'chat_template.jinja'), 'utf8'); } catch { return null; }
  const alt = /(\{%-?\s*if ns\.prev_message_type != 'tool_response' and ns\.prev_message_type != 'tool_call'\s*-?%\}\s*\{\{-?\s*'<\|turn>model\\n'\s*-?\}\}\s*)(\{%-?\s*if not enable_thinking \| default\(false\)\s*-?%\}\s*\{\{-?\s*'<\|channel>thought\\n<channel\|>'\s*-?\}\}\s*\{%-?\s*endif\s*-?%\}\s*)(\{%-?\s*endif\s*-?%\})/;
  return alt.test(t) ? t.replace(alt, '$1$3\n    $2') : null;
}

let kind = null, basis = null, startet = null, uhr = null, einlass = null, seit = null, zuletzt = null, fehler = null, anfragen = 0;
const log = (t) => { try { const d = process.env.ENGINE_BUEROHENGST_ORDNER || join(DATEN, 'ausgabe', 'buerohengst'); mkdirSync(d, { recursive: true }); const f = join(d, 'modell.log'); if (existsSync(f) && statSync(f).size > 2e6) renameSync(f, `${f}.alt`); appendFileSync(f, t); } catch { } };
const freierPort = () => new Promise((ok, nein) => { const s = createServer(); s.unref(); s.on('error', nein); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

let speicherMerk = { pid: null, zeit: 0, gb: null };
let fremd = { adresse: null, zeit: 0, stand: null, laeuft: false };
const herkunft = (a) => a.replace(/\/v1$/, '');
function fremdFragen(e) {
  if (fremd.adresse !== e.adresse) fremd = { adresse: e.adresse, zeit: 0, stand: null, laeuft: false };
  if (fremd.laeuft || Date.now() - fremd.zeit < 10000) return;
  const f = fremd; f.laeuft = true; f.zeit = Date.now();
  holen(`${herkunft(e.adresse)}/lokal/stand`, { headers: { 'X-Engine': ENGINE_NAME }, signal: AbortSignal.timeout(3000) }).then((r) => (r.ok ? r.json() : null))
    .then((j) => { f.stand = j?.modelle ? (j.modelle.find((x) => x.id === e.modellId) ?? { zustand: 'unbekannt' }) : null; })
    .catch(() => { f.stand = null; }).finally(() => { f.laeuft = false; f.zeit = Date.now(); });
}
export function modellZustand() {
  const e = modellEinstellung(), pid = kind?.pid ?? null;
  if (pid && (speicherMerk.pid !== pid || Date.now() - speicherMerk.zeit > 15000)) speicherMerk = { pid, zeit: Date.now(), gb: speicherGB(pid) };
  const z = { name: e.name, extern: !!e.adresse, adresse: e.adresse ? e.adresse.replace(/\/\/[^@/]*@/, '//') : null, da: !!e.adresse || existsSync(join(e.pfad, 'config.json')),
    geladen: !!basis && !startet, startet: !!startet, seit, zuletzt, anfragen, fehler, pid, speicherGB: pid ? speicherMerk.gb : null };
  if (!e.adresse) return z;
  fremdFragen(e); const s = fremd.stand;
  if (!s) return z;
  return { ...z, lokal: true, modellId: e.modellId, geladen: s.zustand === 'ready', startet: s.zustand === 'starting', pid: s.pid ?? null, speicherGB: s.rssGB ?? null };
}

async function starten() {
  const e = modellEinstellung();
  if (process.env.ENGINE_ABLAGE_ORDNER && !process.env.ENGINE_MODELL_ECHT) throw new Error('In Prüfungen lädt Bürohengst kein echtes Modell (ENGINE_MODELL_ADRESSE oder ENGINE_MODELL_ECHT=1 setzen)');
  if (!existsSync(join(e.pfad, 'config.json'))) throw new Error(`Das Modell fehlt: ${e.pfad.replace(WURZEL + '/', '')} (siehe README.md)`);
  if (!existsSync(e.python)) throw new Error('Die Laufzeit fehlt: .venv mit mlx-lm (siehe README.md)');
  const { platz } = await import('./speicher.mjs');
  einlass = await platz('buerohengst-modell', { bedarfGB: BEDARF_GB, prio: 1, neustartbar: true, spaeter: true });
  const port = await freierPort();
  log(`\n── ${new Date().toISOString()} Start ${e.name} auf Port ${port}\n`);
  const v = vorlageMitRuhe(e.pfad);
  const k = spawn(e.python, ['-m', 'mlx_lm', 'server', '--model', e.pfad, '--host', '127.0.0.1', '--port', String(port), '--max-tokens', '900',
    '--chat-template-args', '{"enable_thinking":false}', '--prompt-cache-size', '4', '--allowed-origins', 'http://127.0.0.1:1', '--log-level', 'WARNING', ...(v ? ['--chat-template', v] : [])],
  { stdio: ['ignore', 'pipe', 'pipe'], env: { ...fremdeUmgebung(), HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', PYTHONUNBUFFERED: '1' } });
  mitnehmen(k); einlass.pid(k.pid); kind = k;
  k.stdout.setEncoding('utf8').on('data', (d) => log(d)); k.stderr.setEncoding('utf8').on('data', (d) => log(d));
  k.on('exit', (code, sig) => { log(`── Ende (${code ?? sig})\n`); if (kind === k) { kind = null; basis = null; seit = null; einlass?.frei(); einlass = null; } });
  const b = `http://127.0.0.1:${port}`, bis = Date.now() + START_MS;
  for (;;) {
    if (kind !== k) throw new Error('Der Modell-Server endete beim Start (ausgabe/buerohengst/modell.log)');
    try { const r = await holen(`${b}/v1/models`, { signal: AbortSignal.timeout(2000) }); if (r.ok) break; } catch { }
    if (Date.now() > bis) { stoppen(); throw new Error('Der Modell-Server antwortet nicht'); }
    await warte(250);
  }
  basis = b; seit = new Date().toISOString();
}
export async function entladen() {
  const e = modellEinstellung();
  stoppen();
  if (!e.adresse) return { ok: true };
  const r = await holen(`${herkunft(e.adresse)}/lokal/entladen`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Engine': ENGINE_NAME }, body: JSON.stringify({ id: e.modellId }), signal: AbortSignal.timeout(15000) });
  fremd.zeit = 0;
  if (!r.ok) throw new Error(`Die Local Engine hat nicht entladen (HTTP ${r.status})`);
  return { ok: true };
}
export function stoppen() {
  clearTimeout(uhr); uhr = null;
  const k = kind; kind = null; basis = null; seit = null;
  if (k && k.exitCode === null && k.signalCode === null) { try { baumBeenden(k, 'SIGTERM'); } catch { } setTimeout(() => { if (k.exitCode === null && k.signalCode === null) try { baumBeenden(k, 'SIGKILL'); } catch { } }, 5000).unref(); }
  einlass?.frei(); einlass = null;
}
function ruheUhr() { clearTimeout(uhr); if (!kind) return; uhr = setTimeout(() => { if (!startet) stoppen(); }, RUHE_MS); uhr.unref?.(); }
export async function bereit() {
  const e = modellEinstellung();
  if (e.adresse) { if (kind || startet) stoppen(); basis = herkunft(e.adresse); return; }
  if (basis && kind) return;
  startet ??= starten().finally(() => { startet = null; });
  await startet;
}

const LEERLAUF = 300;
const werkzeugAufruf = (t, i) => {
  let args = t.function?.arguments ?? {};
  if (typeof args === 'string') { try { args = JSON.parse(args || '{}'); } catch { args = { _unlesbar: args.slice(0, 200) }; } }
  return { id: t.id ?? `r${i}`, name: t.function?.name ?? '', args: args && typeof args === 'object' ? args : {} };
};
export async function chat(nachrichten, werkzeuge, { maxTokens = 900 } = {}) {
  const ab = new AbortController(), uhrA = setTimeout(() => ab.abort(new DOMException('Zeitlimit', 'TimeoutError')), ANFRAGE_MS);
  try {
    await bereit();
    const e = modellEinstellung();
    const r = await holen(`${basis}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Engine': ENGINE_NAME }, signal: ab.signal,
      body: JSON.stringify({ model: e.adresse ? e.modellId : 'default_model', messages: nachrichten, tools: werkzeuge, temperature: 0, max_tokens: maxTokens, stream: true, stream_options: { include_usage: true } }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(`Modell: ${j.error?.message ?? j.error ?? `HTTP ${r.status}`}`); }
    let content = '', denken = '', usage = null, rest = '', leerlauf = false;
    const rufe = new Map();
    const dec = new TextDecoder();
    try {
    lesen: for await (const stueck of r.body) {
      rest += dec.decode(stueck, { stream: true });
      let n;
      while ((n = rest.indexOf('\n')) >= 0) {
        const zeile = rest.slice(0, n).trim(); rest = rest.slice(n + 1);
        if (!zeile.startsWith('data:')) continue;
        const daten = zeile.slice(5).trim(); if (daten === '[DONE]') break lesen;
        let j; try { j = JSON.parse(daten); } catch { continue; }
        if (j.usage) usage = j.usage;
        const d = j.choices?.[0]?.delta ?? j.choices?.[0]?.message ?? {};
        if (typeof d.content === 'string') content += d.content;
        if (typeof d.reasoning === 'string') denken += d.reasoning;
        for (const [i, t] of (d.tool_calls ?? []).entries()) {
          const k = t.index ?? (rufe.size && !t.id ? rufe.size - 1 : rufe.size + i), alt = rufe.get(k) ?? { id: t.id, function: { name: '', arguments: '' } };
          if (t.id) alt.id = t.id;
          if (t.function?.name) alt.function.name = alt.function.name || t.function.name;
          if (t.function?.arguments != null) alt.function.arguments = typeof t.function.arguments === 'string' ? alt.function.arguments + t.function.arguments : t.function.arguments;
          rufe.set(k, alt);
        }
        if (!rufe.size && (denken.length > LEERLAUF || (content.length > LEERLAUF && !/[A-Za-zÄÖÜäöüß]/.test(content)))) { leerlauf = true; break lesen; }
      }
    }
    } catch (x) { if (!leerlauf) throw x; }
    if (leerlauf) try { ab.abort(); } catch { }
    anfragen++; zuletzt = new Date().toISOString(); fehler = null;
    return { content: leerlauf ? '' : content, tool_calls: [...rufe.values()].map(werkzeugAufruf), usage, leerlauf };
  } catch (e) {
    const zeitlimit = e.name === 'TimeoutError' || ab.signal.reason?.name === 'TimeoutError';
    fehler = zeitlimit ? 'Das Modell antwortete nicht rechtzeitig' : e.message;
    if (zeitlimit) stoppen();
    throw new Error(fehler);
  } finally { clearTimeout(uhrA); ruheUhr(); }
}
