
import { existsSync } from 'node:fs';
import { umgebungsPfad, UMGEBUNGEN } from './arbeitskopie.mjs';

export function testUmgebung(env = process.env) { const e = { ...env }; delete e.NODE_TEST_CONTEXT; return e; }

export function testAuswerten(ausgabe, { uebersprungenRot = false, wurzel, umgebungen = [] } = {}) {
  const zahl = (name) => { const m = new RegExp(`^(?:#|ℹ) ${name} (\\d+)`, 'm').exec(ausgabe); return m ? Number(m[1]) : null; };
  const bestanden = zahl('pass'), uebersprungen = zahl('skipped') ?? 0;
  const zeilen = [...ausgabe.matchAll(/^\s*﹣ (.+?) \([\d.]+ms\)(?: # (.*))?$/gm)];
  const namen = zeilen.map(m => m[1]);
  const hinweise = [...new Set([...ausgabe.matchAll(/^\s*(?:ℹ |# )?Hinweis: (.+?)\s*$/gm)].map(m => m[1]))];
  const liste = namen.length ? `: ${namen.slice(0, 8).join('; ')}${namen.length > 8 ? `; … (${namen.length - 8} weitere)` : ''}` : '';
  const skip = uebersprungen ? `, ${uebersprungen} übersprungen${liste}` : '';
  if (bestanden === null) return { rot: true, text: 'Tests: In der Ausgabe steht keine Zahl bestandener Tests (lief wirklich etwas?)', bestanden: 0, uebersprungen, namen, hinweise };
  if (bestanden < 1) return { rot: true, text: `Tests: kein Test bestanden${skip}`, bestanden, uebersprungen, namen, hinweise };
  const text = `Tests: ${bestanden} bestanden${skip}`;
  if (uebersprungen && wurzel) {
    const orte = [...UMGEBUNGEN, ...(Array.isArray(umgebungen) ? umgebungen : [])];
    for (const [, , grund] of zeilen) {
      const m = /^(?:Umgebung fehlt: (.+)$|keine? (\S+)(?:\s|$))/.exec(grund ?? '');
      if (!m) continue;
      const pfad = (m[1] ?? m[2]).replaceAll('\\', '/');
      if (pfad.startsWith('/') || pfad.includes(':') || pfad.split('/').some(t => !t || t === '..' || t === '.')) continue;
      if (orte.some(o => pfad === o || pfad.startsWith(o + '/')) && !existsSync(umgebungsPfad(wurzel, pfad)))
        return { rot: true, bestanden, uebersprungen, namen, hinweise, text: `${text}. Fehlende Umgebung: ${pfad} (auch über umgebungsPfad nicht gefunden)` };
    }
  }
  if (uebersprungen && uebersprungenRot) return { rot: true, text: `${text} (engine.json → pflicht.uebersprungenRot verlangt, dass nichts übersprungen wird: Python, Chrome o. Ä. bereitstellen)`, bestanden, uebersprungen, namen, hinweise };
  return { rot: false, text, bestanden, uebersprungen, namen, hinweise };
}
