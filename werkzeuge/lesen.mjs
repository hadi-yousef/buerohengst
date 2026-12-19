import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { laufen, pdftoppm, pdftotext, textutil } from './plattform.mjs';
import { mailZerlegen } from './mime.mjs';

export const LESBAR = { '.pdf': 'pdf', '.jpg': 'bild', '.jpeg': 'bild', '.png': 'bild', '.heic': 'bild', '.heif': 'bild', '.webp': 'bild', '.tif': 'bild', '.tiff': 'bild',
  '.gif': 'bild', '.bmp': 'bild', '.eml': 'mail', '.txt': 'text', '.md': 'text', '.csv': 'text', '.docx': 'dokument', '.doc': 'dokument', '.rtf': 'dokument', '.odt': 'dokument',
  '.html': 'dokument', '.htm': 'dokument' };
export const dateiArt = (name) => LESBAR[extname(String(name ?? '')).toLowerCase()] ?? null;
const SEITEN_TEXT = 20, SEITEN_SCAN = 6, AUFLOESUNG = 200, ANHAENGE = 6;
export const ZEICHEN_ANFANG = 12000, ZEICHEN_ENDE = 4000;
export const GEFAEHRLICH = /\.(exe|scr|com|bat|cmd|pif|vbs|vbe|js|jse|wsf|wsh|ps1|msi|msp|jar|apk|dmg|pkg|app|lnk|iso|img|hta|cpl|reg|docm|xlsm|pptm|sh|command)$/i;

export function kuerzen(t) {
  const s = String(t ?? '');
  return s.length <= ZEICHEN_ANFANG + ZEICHEN_ENDE ? s : `${s.slice(0, ZEICHEN_ANFANG)}\n\n[… ${s.length - ZEICHEN_ANFANG - ZEICHEN_ENDE} Zeichen ausgelassen …]\n\n${s.slice(-ZEICHEN_ENDE)}`;
}
const sauber = (t) => String(t ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000e-\u001f]/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
const zeichen = (t) => String(t ?? '').replace(/\s/g, '').length;
const alsText = (b) => { const u = b.toString('utf8'); return u.includes('�') ? b.toString('latin1') : u.replace(/^﻿/, ''); };

async function ocr(bild) {
  let h; try { h = await import('./helfer.mjs'); } catch { throw new Error('Texterkennung fehlt (werkzeuge/helfer.mjs)'); }
  const r = await h.textErkennen(bild); return r?.text ?? '';
}
async function pdfLesen(pfad, hinweise) {
  const t = pdftotext() ? await laufen(pdftotext(), ['-layout', '-enc', 'UTF-8', '-l', SEITEN_TEXT, pfad, '-'], { ms: 60000 }) : null;
  if (t == null && !pdftotext()) hinweise.push('pdftotext fehlt (Poppler)');
  const seiten = (t ?? '').split('\f').filter((s) => s.trim());
  if (zeichen(t) >= 60 * Math.max(1, Math.min(seiten.length, 3))) return { text: sauber(seiten.join('\n\n')), seiten: seiten.length, erkannt: false };
  if (!pdftoppm()) { hinweise.push('pdftoppm fehlt (Poppler)'); return { text: sauber(t), seiten: seiten.length, erkannt: false }; }
  const tmp = mkdtempSync(join(tmpdir(), 'buerohengst-seiten-'));
  try {
    await laufen(pdftoppm(), ['-r', AUFLOESUNG, '-png', '-l', SEITEN_SCAN, pfad, join(tmp, 's')], { ms: 120000 });
    const bilder = readdirSync(tmp).filter((f) => f.endsWith('.png')).sort();
    if (!bilder.length) { hinweise.push('Die Seiten des PDFs ließen sich nicht als Bild lesen'); return { text: sauber(t), seiten: 0, erkannt: false }; }
    const teile = [];
    for (const [i, b] of bilder.entries()) teile.push(bilder.length > 1 ? `[Seite ${i + 1}]\n${await ocr(join(tmp, b))}` : await ocr(join(tmp, b)));
    return { text: sauber(teile.join('\n\n')), seiten: bilder.length, erkannt: true };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
async function dokumentLesen(pfad, hinweise) {
  if (!textutil()) { hinweise.push('Word und RTF liest Bürohengst nur am Mac (textutil)'); return ''; }
  return sauber(await laufen(textutil(), ['-convert', 'txt', '-stdout', pfad], { ms: 60000 }) ?? '');
}
const zeit = (d) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export const anhangName = (n, i) => { const s = basename(String(n ?? '')).replace(/[\\/:\u0000-\u001f]/g, '-').replace(/^\.+/, '').trim().slice(0, 120); return s || `Anhang ${i + 1}`; };

export async function lesen(pfad, { tiefe = 0 } = {}) {
  const art = dateiArt(pfad), hinweise = [], verdaechtig = [];
  if (!art) return { art: null, quelle: 'datei', text: '', seiten: 0, erkannt: false, anhaenge: [], verdaechtig, hinweise: ['Dieses Format liest Bürohengst nicht'] };
  if (art === 'pdf') { const r = await pdfLesen(pfad, hinweise); return { art, quelle: r.erkannt ? 'scan' : 'datei', ...r, anhaenge: [], verdaechtig, hinweise }; }
  if (art === 'bild') return { art, quelle: 'scan', text: sauber(await ocr(pfad)), seiten: 1, erkannt: true, anhaenge: [], verdaechtig, hinweise };
  if (art === 'dokument') return { art, quelle: 'datei', text: await dokumentLesen(pfad, hinweise), seiten: 1, erkannt: false, anhaenge: [], verdaechtig, hinweise };
  if (art === 'text') return { art, quelle: 'hand', text: sauber(alsText(readFileSync(pfad))), seiten: 1, erkannt: false, anhaenge: [], verdaechtig, hinweise };
  const m = mailZerlegen(readFileSync(pfad)), teile = [], anhaenge = [];
  const von = m.vonName && m.vonAdresse ? `${m.vonName} <${m.vonAdresse}>` : m.vonAdresse ?? m.vonName ?? '';
  teile.push([von && `Von: ${von}`, m.datum && `Datum: ${zeit(m.datum)}`, m.betreff && `Betreff: ${m.betreff}`].filter(Boolean).join('\n'), sauber(m.text));
  for (const [i, a] of m.anhaenge.entries()) {
    const name = anhangName(a.name, i), aArt = dateiArt(name) ?? (a.typ === 'application/pdf' ? 'pdf' : a.typ.startsWith('image/') ? 'bild' : null);
    const gefaehrlich = GEFAEHRLICH.test(name);
    anhaenge.push({ name, typ: a.typ, daten: a.daten, art: aArt, gefaehrlich });
    if (gefaehrlich) { verdaechtig.push(`Anhang „${name}“ ist ein Programm oder Skript`); teile.push(`(Anhang: ${name} – ein Programm, nicht geöffnet)`); continue; }
    if (!aArt || aArt === 'mail' || tiefe > 0 || i >= ANHAENGE) { teile.push(`(Anhang: ${name})`); continue; }
    const tmp = mkdtempSync(join(tmpdir(), 'buerohengst-anhang-')), datei = join(tmp, dateiArt(name) ? name : `${name}.${aArt === 'pdf' ? 'pdf' : 'png'}`);
    try {
      writeFileSync(datei, a.daten);
      const r = await lesen(datei, { tiefe: tiefe + 1 });
      hinweise.push(...r.hinweise);
      teile.push(`--- Anhang: ${name} ---\n${r.text || '(kein Text erkannt)'}`);
    } catch (e) { hinweise.push(`Anhang „${name}“: ${e.message}`); teile.push(`(Anhang: ${name} – nicht lesbar)`); }
    finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  return { art, quelle: 'mail', text: teile.filter(Boolean).join('\n\n'), seiten: 1, erkannt: false, anhaenge, verdaechtig, hinweise,
    mail: { betreff: m.betreff, vonName: m.vonName, vonAdresse: m.vonAdresse, datum: m.datum } };
}
