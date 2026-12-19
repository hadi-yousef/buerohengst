import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ORDNER, stand, jobs, lebt } from './speicher.mjs';

const zustaende = () => { const m = new Map(); try { for (const l of execFileSync('ps', ['-A', '-o', 'pid=,stat='], { encoding: 'utf8' }).trim().split('\n')) { const [p, st] = l.trim().split(/\s+/); m.set(+p, st); } } catch { } return m; };
const angehalten = (j, z = zustaende()) => j.filter((x) => (z.get(x.pid) ?? '').startsWith('T'));
const zeit = () => new Date().toTimeString().slice(0, 8);
const fmt = (s) => `${s.verfuegbarGB.toFixed(1)}/${s.gesamtGB.toFixed(0)} GB verfügbar, Reserve ${s.reserveGB.toFixed(1)}, ${s.druck}${s.swapGB > 0.5 ? `, Swap ${s.swapGB.toFixed(1)} GB` : ''}`;

if (process.argv.includes('--stand')) {
  const s = stand(), j = jobs(), a = new Set(angehalten(j).map((x) => x.pid));
  console.log(`Speicher: ${fmt(s)}`);
  let w = null; try { w = +readFileSync(join(ORDNER, 'waechter.pid'), 'utf8'); } catch { }
  console.log(`Wächter: ${w && lebt(w) ? `läuft (pid ${w})` : 'läuft nicht (startet beim nächsten schweren Werkzeug)'} · Protokoll ${join(ORDNER, 'waechter.log')}`);
  for (const x of j) console.log(`  ${a.has(x.pid) ? '⏸' : '▶'} ${x.name} (pid ${x.pid}, ${x.bedarfGB} GB, Prio ${x.prio}${x.neustartbar ? ', neu startbar' : ''}, seit ${Math.round((Date.now() - x.start) / 1000)} s)`);
  if (!j.length) console.log('  keine angemeldeten Jobs');
} else {
  mkdirSync(ORDNER, { recursive: true });
  let alt = 0; try { alt = +readFileSync(join(ORDNER, 'waechter.pid'), 'utf8'); } catch { }
  if (alt !== process.pid && lebt(alt)) { console.log(`${new Date().toTimeString().slice(0, 8)} Wächter läuft schon (pid ${alt})`); } else {
  writeFileSync(join(ORDNER, 'waechter.pid'), String(process.pid));
  console.log(`${zeit()} Wächter gestartet (pid ${process.pid}) · ${fmt(stand())}`);
  const baum = (pid) => {
    let rows = [];
    try { rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number)); } catch { return [pid]; }
    const out = [pid];
    for (let i = 0; i < out.length; i++) for (const [p, pp] of rows) if (pp === out[i] && !out.includes(p)) out.push(p);
    return out;
  };
  const signal = (pid, sig) => { if (!lebt(pid)) return; for (const p of baum(pid)) { if (p > 1 && p !== process.pid) try { process.kill(p, sig); } catch { } } };
  let kritischSeit = 0, ruheBis = 0, leerSeit = Date.now();
  const takt = setInterval(() => {
    const s = stand(), j = jobs().filter((x) => lebt(x.pid) && x.pid !== process.pid), jetzt = Date.now();
    let pause = angehalten(j);
    const laufen = j.filter((x) => !pause.some((p) => p.pid === x.pid));
    if (!j.length) { if (jetzt - leerSeit > 10 * 60_000) { console.log(`${zeit()} Wächter endet (10 min ohne Jobs)`); clearInterval(takt); return; } } else leerSeit = jetzt;
    kritischSeit = s.druck === 'kritisch' ? (kritischSeit || jetzt) : 0;
    if (jetzt < ruheBis) return;
    const eng = s.verfuegbarGB < s.reserveGB || s.druck === 'kritisch';
    if (eng && laufen.length > 1) {
      const opfer = [...laufen].sort((a, b) => a.prio - b.prio || b.start - a.start)[0];
      signal(opfer.pid, 'SIGSTOP'); pause.push(opfer); ruheBis = jetzt + 4000;
      console.log(`${zeit()} ⏸ ${opfer.name} (pid ${opfer.pid}) angehalten · ${fmt(s)}`);
    } else if (kritischSeit && jetzt - kritischSeit > 20_000) {
      const weg = [...j].filter((x) => x.neustartbar).sort((a, b) => b.start - a.start)[0];
      if (weg) {
        signal(weg.pid, 'SIGCONT'); signal(weg.pid, 'SIGTERM'); pause = pause.filter((p) => p.pid !== weg.pid); ruheBis = jetzt + 6000; kritischSeit = jetzt;
        console.log(`${zeit()} ✗ ${weg.name} (pid ${weg.pid}) beendet – Speicher seit 20 s kritisch, Job neu starten · ${fmt(s)}`);
      }
    } else if (pause.length && !eng) {
      const naechster = [...pause].sort((a, b) => b.prio - a.prio || a.start - b.start)[0];
      if (s.verfuegbarGB - naechster.bedarfGB >= s.reserveGB || !laufen.length) {
        signal(naechster.pid, 'SIGCONT'); pause = pause.filter((p) => p.pid !== naechster.pid); ruheBis = jetzt + 6000;
        console.log(`${zeit()} ▶ ${naechster.name} (pid ${naechster.pid}) fortgesetzt · ${fmt(s)}`);
      }
    }
  }, 2000);
  }
}
