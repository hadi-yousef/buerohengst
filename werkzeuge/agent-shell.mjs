
export function teile(befehl) {
  const s = String(befehl ?? ''), aus = [];
  let woerter = [], wort = '', inWort = false, q = null, ziel = null, schreibt = false, ziele = [], quellen = [];
  const wortEnde = () => {
    if (inWort) { if (ziel === 'aus') { if (wort !== '/dev/null') schreibt = true; ziele.push(wort); } else if (ziel === 'ein') quellen.push(wort); else woerter.push(wort); ziel = null; }
    wort = ''; inWort = false;
  };
  const teilEnde = () => { wortEnde(); if (woerter.length || schreibt || quellen.length) aus.push({ woerter, schreibt, ziele, ...(quellen.length ? { quellen } : {}) }); woerter = []; schreibt = false; ziele = []; quellen = []; ziel = null; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i], n = s[i + 1];
    if (q === "'") { if (c === "'") q = null; else wort += c; continue; }
    if (q === '"') {
      if (c === '"') q = null;
      else if (c === '\\' && '"\\$`'.includes(n ?? '')) { wort += n; i++; }
      else if (c === '`' || (c === '$' && n === '(')) return null;
      else wort += c;
      continue;
    }
    if (c === "'" || c === '"') { q = c; inWort = true; continue; }
    if (c === '\\') { if (n === '\n') { i++; continue; } wort += n ?? ''; i++; inWort = true; continue; }
    if (c === '`' || (c === '$' && n === '(') || ((c === '<' || c === '>') && n === '(')) return null;
    if (c === '<' && n === '<') return null;
    if (c === ' ' || c === '\t') { wortEnde(); continue; }
    if (c === '\n' || c === ';' || c === '(' || c === ')') { teilEnde(); continue; }
    if (c === '&') {
      if (n === '&') { teilEnde(); i++; continue; }
      if (n === '>') { wortEnde(); i++; if (s[i + 1] === '>') i++; ziel = 'aus'; continue; }
      teilEnde(); continue;
    }
    if (c === '|') { teilEnde(); if (n === '|' || n === '&') i++; continue; }
    if (c === '>') {
      if (inWort && /^\d+$/.test(wort)) { wort = ''; inWort = false; } else wortEnde();
      if (n === '>' || n === '|') i++;
      if (s[i + 1] === '&') { i++; let j = i + 1; while (/[\d-]/.test(s[j] ?? '')) j++; if (j > i + 1 && /^[\s;&|()<>]?$/.test(s[j] ?? '')) { i = j - 1; continue; } }
      ziel = 'aus'; continue;
    }
    if (c === '<') { wortEnde(); ziel = 'ein'; continue; }
    wort += c; inWort = true;
  }
  if (q) return null;
  teilEnde();
  return aus;
}

const name = (w) => String(w ?? '').split('/').pop();
const VORWORT = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', '{', '}', 'done', 'fi', 'esac', ';;', 'time']);
export const HUELLE = new Set(['env', 'nohup', 'command', 'exec', 'caffeinate', 'nice', 'timeout', 'sudo', 'xargs', 'builtin', 'arch', 'stdbuf', 'unbuffer', 'doas', 'chronic', 'watch', 'parallel',
  'npx', 'bunx', 'pnpx', 'uvx', 'setsid', 'taskpolicy', 'gtimeout', 'ionice', 'noglob', 'nocorrect', 'xcrun', 'rlwrap', 'script', 'sandbox-exec', 'entr', 'watchexec', 'flock']);
const STARTER = { npm: /^(exec|x)$/, pnpm: /^(exec|dlx)$/, yarn: /^(exec|dlx)$/, bun: /^x$/, uv: /^(run|x)$/, poetry: /^run$/, pipx: /^run$/, mise: /^(exec|x)$/, direnv: /^exec$/, pdm: /^run$/, hatch: /^run$/ };
const SETZT = new Set(['export', 'local', 'declare', 'typeset', 'readonly']);
const SHELL = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
export const ZUWEISUNG = /^[A-Za-z_][A-Za-z0-9_]*=/;

const MAX_BEFEHLE = 400;
function sammeln(woerter, tiefe, aus, leer = false) {
  const roh = (woerter ?? []).map(String);
  let w = roh.filter((x) => x !== '');
  leer ||= roh.length !== w.length;
  if (w.length && w.every((x) => ZUWEISUNG.test(x))) { for (const x of w) { const i = x.indexOf('='); aus.vars.set(x.slice(0, i), x.slice(i + 1)); } return; }
  while (w.length && (VORWORT.has(w[0]) || ZUWEISUNG.test(w[0]))) w = w.slice(1);
  if (SETZT.has(w[0])) for (const x of w.slice(1)) if (ZUWEISUNG.test(x)) { const i = x.indexOf('='); aus.vars.set(x.slice(0, i), x.slice(i + 1)); }
  const v = /^\$\{?([A-Za-z_]\w*)\}?$/.exec(w[0] ?? ''); if (v && aus.vars.has(v[1]) && !String(aus.vars.get(v[1])).includes(ERSETZT)) w = [...String(aus.vars.get(v[1])).split(/\s+/).filter(Boolean), ...w.slice(1)];
  if (!w.length) return;
  if (tiefe > 6 || aus.liste.length >= MAX_BEFEHLE) { aus.zuViel = true; return; }
  const k = w.join('\0'); if (aus.gesehen.has(k)) return; aus.gesehen.add(k);
  if (leer) w.leer = true;
  aus.liste.push(w);
  const p = name(w[0]), rest = w.slice(1);
  if (HUELLE.has(p) || STARTER[p]?.test(rest.find((x) => !x.startsWith('-')) ?? '')) { if (p === 'command' && /^-[vV]$/.test(rest[0] ?? '')) return;
    for (let i = 0; i < rest.length; i++) sammeln(rest.slice(i), tiefe + 1, aus, leer); return; }
  if (p === 'find') { rest.forEach((x, i) => { if (/^-(exec|execdir|ok|okdir)$/.test(x)) sammeln(rest.slice(i + 1).filter((y) => y !== ';' && y !== '+'), tiefe + 1, aus, leer); }); return; }
  if (p === 'eval') return zeile(rest.join(' '), tiefe + 1, aus);
  if (SHELL.has(p)) {
    const i = rest.findIndex((x) => /^-[A-Za-z]*c[A-Za-z]*$/.test(x));
    const skript = i < 0 ? undefined : rest.slice(i + 1).find((x) => !x.startsWith('-'));
    if (skript !== undefined) zeile(skript, tiefe + 1, aus);
  }
}
function zeile(befehl, tiefe, aus) {
  const zeilen = entfalten(befehl);
  if (!zeilen) { aus.versteckt = true; return; }
  for (const z of zeilen) { const t = teile(z); if (!t) { aus.versteckt = true; continue; } for (const teil of t) { aus.ziele.push(...teil.ziele); aus.quellen.push(...teil.quellen ?? []); sammeln(teil.woerter, tiefe, aus); } }
}
export function befehle(befehl) {
  const aus = { versteckt: false, zuViel: false, liste: [], ziele: [], quellen: [], gesehen: new Set(), vars: new Map() };
  zeile(String(befehl ?? ''), 0, aus);
  aus.werte = Object.fromEntries(aus.vars); delete aus.gesehen; delete aus.vars;
  return aus;
}

export const ERSETZT = '\u27e8$\u27e9';
const SHELL_EMPFAENGER = /(^|[\s;&|(])(sh|bash|zsh|dash|ksh|fish|eval|source|\.)(\s|$)/, OSA_EMPFAENGER = /(^|[\s;&|(])osascript(\s|$)/;
const shellWort = (t) => `'${String(t).replace(/'/g, `'\\''`)}'`;
export function entfalten(befehl, tiefe = 0) {
  if (tiefe > 6) return null;
  const innen = [];
  let s = String(befehl ?? '').replace(/<<(-?)[ \t]*(['"]?)([A-Za-z_][\w-]*)\2([^\n]*)\n([\s\S]*?)\n[ \t]*\3[ \t]*(?=\n|$)/g, (m, strich, q, marke, rest, koerper, off, ganz) => {
    const davor = ganz.slice(ganz.lastIndexOf('\n', off) + 1, off);
    if (SHELL_EMPFAENGER.test(` ${davor} `) || /\|\s*(sh|bash|zsh|dash|ksh)\b/.test(rest)) innen.push(koerper);
    else if (OSA_EMPFAENGER.test(` ${davor} `) || /\|\s*osascript\b/.test(rest)) innen.push(`osascript -e ${shellWort(koerper)}`);
    return ` ${rest}`;
  });
  if (/<<(?!<)/.test(s.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, ''))) return null;
  let aus = '', q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i], n = s[i + 1];
    if (q === "'") { aus += c; if (c === "'") q = null; continue; }
    if (c === '\\') { aus += c + (n ?? ''); i++; continue; }
    if (c === "'" && q !== '"') { q = "'"; aus += c; continue; }
    if (c === '"') { q = q === '"' ? null : '"'; aus += c; continue; }
    const auf = (c === '$' || ((c === '<' || c === '>') && !q)) && n === '(';
    if (auf || c === '`') {
      let j = i + (c === '`' ? 1 : 2), tiefeK = 1, qq = null;
      for (; j < s.length; j++) {
        const d = s[j];
        if (qq) { if (d === qq) qq = null; else if (d === '\\' && qq === '"') j++; continue; }
        if (d === '\\') { j++; continue; }
        if (d === "'" || d === '"') { qq = d; continue; }
        if (c === '`') { if (d === '`') { tiefeK = 0; break; } continue; }
        if (d === '(') tiefeK++; else if (d === ')' && --tiefeK === 0) break;
      }
      if (tiefeK !== 0) return null;
      const inner = s.slice(i + (c === '`' ? 1 : 2), j), wo = /^\s*(?:which|command\s+-v|type\s+-[pP])\s+([\w.+-]+)\s*$/.exec(inner);
      innen.push(inner); aus += wo ? wo[1] : ERSETZT; i = j; continue;
    }
    aus += c;
  }
  if (q) return null;
  const tief = [];
  for (const t of innen) { const z = entfalten(t, tiefe + 1); if (!z) return null; tief.push(...z); }
  return [aus, ...tief];
}
