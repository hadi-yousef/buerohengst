import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { KORB, allesLesen, ablageOrt, heute } from './post.mjs';
import { downloads, ersetzen, oeffnen, zeigen } from './plattform.mjs';
import { tageZwischen } from '../public/post-zeit.js';

export const TABELLEN = {
  rechnungen: { name: 'Rechnungen', spalten: [['eingang', 'Eingang', 'datum'], ['aussteller', 'Aussteller', 'text'], ['titel', 'Worum', 'text'], ['zweck', 'Zweck', 'text'],
    ['betrag', 'Betrag', 'euro'], ['waehrung', 'Währung', 'text'], ['faellig', 'Fällig', 'datum'], ['iban', 'IBAN', 'text'], ['stand', 'Stand', 'text'], ['ordner', 'Ordner', 'text']] },
  belege: { name: 'Belege', spalten: [['datum', 'Datum', 'datum'], ['aussteller', 'Von', 'text'], ['titel', 'Worum', 'text'], ['art', 'Art', 'text'], ['betrag', 'Betrag', 'euro'],
    ['waehrung', 'Währung', 'text'], ['ordner', 'Ordner', 'text']] },
  abos: { name: 'Abos und Verträge', spalten: [['aussteller', 'Anbieter', 'text'], ['titel', 'Worum', 'text'], ['betrag', 'Betrag', 'euro'], ['rhythmus', 'Rhythmus', 'text'],
    ['proMonat', 'Je Monat', 'euro'], ['kuendigen', 'Kündigen bis', 'datum'], ['seit', 'Bekannt seit', 'datum'], ['ordner', 'Ordner', 'text']] },
  fristen: { name: 'Fristen und Termine', spalten: [['datum', 'Datum', 'datum'], ['uhr', 'Uhrzeit', 'text'], ['art', 'Art', 'text'], ['was', 'Was', 'text'], ['aussteller', 'Von', 'text'],
    ['titel', 'Schriftstück', 'text'], ['stand', 'Stand', 'text'], ['ordner', 'Ordner', 'text']] },
};
const RHYTHMUS = { monatlich: ['monatlich', 1], vierteljaehrlich: ['vierteljährlich', 3], halbjaehrlich: ['halbjährlich', 6], jaehrlich: ['jährlich', 12] };
const BELEG = { bezahlt: 'bezahlt', gutschrift: 'Gutschrift', abbuchung: 'Abbuchung' };
const cent = (x) => Math.round(Number(x) * 100);
const ruhig = (p) => p.stand === 'erledigt' || p.stand === 'abgelegt';

function standRechnung(p, b) {
  if (p.verdacht) return 'Verdacht';
  if (p.stand === 'erledigt') return 'bezahlt';
  if (p.stand === 'abgelegt') return 'abgelegt';
  return b.tage != null && b.tage < 0 ? 'überfällig' : 'offen';
}
const NR = '[\\s.:#-]*(?:nr|nummer|no)?\\.?[\\s:#-]*((?=[A-Z0-9\\-\\/]*\\d)[A-Z0-9][A-Z0-9\\-\\/]{3,})';
const NUMMERN = [new RegExp(`(?:z[aä]hlpunkt|vertragskonto|vertrags?|versicherungs|polizzen?|police|mitglieds)\\w*${NR}`, 'i'), new RegExp(`kunden\\w*${NR}`, 'i')];
export function vertragSchluessel(p, b) {
  const wo = [String(b.zweck ?? ''), String(p._text ?? '').slice(0, 5000)];
  let m = null; for (const r of NUMMERN) { for (const t of wo) { m = r.exec(t); if (m) break; } if (m) break; }
  const wer = String(p.absender ?? p.titel).toLowerCase().trim();
  return m ? `${wer}|nr:${m[1].toLowerCase()}` : `${wer}|worum:${String(p.titel ?? '').toLowerCase().replace(/\s+/g, ' ').trim()}`;
}
const basis = (p) => ({ ordner: p.ordner, id: p.id, titel: p.titel, aussteller: p.absender ?? null, eingang: String(p.eingang ?? '').slice(0, 10) || null, verdacht: !!p.verdacht });

export function tabelle(art, a = allesLesen()) {
  const t = TABELLEN[art]; if (!t) throw Object.assign(new Error('Diese Tabelle gibt es nicht.'), { code: 404 });
  const h = a.h, posten = a.posten.filter((p) => !p.lose && !p.doppelt), zeilen = [];
  const jahr = String(h).slice(0, 4);
  if (art === 'rechnungen') {
    for (const p of posten) for (const b of p.betraege.filter((x) => x.art === 'rechnung')) {
      zeilen.push({ ...basis(p), zweck: b.zweck ?? null, betrag: b.betrag, waehrung: b.waehrung, faellig: b.faellig ?? null, tage: b.faellig ? tageZwischen(h, b.faellig) : null,
        iban: b.iban ?? null, ibanOk: b.ibanOk ?? null, vorgemerkt: p.stand === 'vorgemerkt', stand: standRechnung(p, { tage: b.faellig ? tageZwischen(h, b.faellig) : null }) });
    }
    zeilen.sort((x, y) => (['offen', 'überfällig'].includes(y.stand) - ['offen', 'überfällig'].includes(x.stand)) || String(x.faellig ?? '9999').localeCompare(String(y.faellig ?? '9999')) || String(y.eingang).localeCompare(String(x.eingang)));
    const eur = zeilen.filter((z) => z.waehrung === 'EUR' && !z.verdacht), summe = (l) => l.reduce((s, z) => s + cent(z.betrag), 0) / 100;
    const offen = eur.filter((z) => z.stand === 'offen' || z.stand === 'überfällig');
    return { art, name: t.name, heute: h, zeilen, summen: [
      { name: 'Offen', wert: summe(offen), zahl: offen.length, ton: offen.length ? 'o' : '' },
      { name: 'Überfällig', wert: summe(eur.filter((z) => z.stand === 'überfällig')), zahl: eur.filter((z) => z.stand === 'überfällig').length, ton: eur.some((z) => z.stand === 'überfällig') ? 'r' : '' },
      { name: 'Fällig in 7 Tagen', wert: summe(offen.filter((z) => z.tage != null && z.tage >= 0 && z.tage <= 7)), zahl: offen.filter((z) => z.tage != null && z.tage >= 0 && z.tage <= 7).length },
      { name: `Bezahlt ${jahr}`, wert: summe(eur.filter((z) => z.stand === 'bezahlt' && String(z.faellig ?? z.eingang).startsWith(jahr))), zahl: eur.filter((z) => z.stand === 'bezahlt' && String(z.faellig ?? z.eingang).startsWith(jahr)).length },
    ], fremd: zeilen.filter((z) => z.waehrung !== 'EUR').length };
  }
  if (art === 'belege') {
    for (const p of posten) for (const b of p.betraege.filter((x) => BELEG[x.art])) zeilen.push({ ...basis(p), datum: b.datum ?? (String(p.datum ?? p.eingang ?? '').slice(0, 10) || null), art: BELEG[b.art], belegArt: b.art, betrag: b.betrag, waehrung: b.waehrung });
    for (const p of posten.filter((x) => x.stand === 'erledigt' && !x.verdacht)) for (const b of p.betraege.filter((x) => x.art === 'rechnung')) zeilen.push({ ...basis(p), datum: b.faellig ?? (String(p.eingang ?? '').slice(0, 10) || null), art: 'Rechnung bezahlt', belegArt: 'rechnung', betrag: b.betrag, waehrung: b.waehrung });
    zeilen.sort((x, y) => String(y.datum ?? '').localeCompare(String(x.datum ?? '')));
    const eur = zeilen.filter((z) => z.waehrung === 'EUR' && !z.verdacht && String(z.datum ?? '').startsWith(jahr)), summe = (f) => eur.filter(f).reduce((s, z) => s + cent(z.betrag), 0) / 100;
    const monat = String(h).slice(0, 7);
    return { art, name: t.name, heute: h, zeilen, summen: [
      { name: `Ausgaben ${jahr}`, wert: summe((z) => z.belegArt !== 'gutschrift'), zahl: eur.filter((z) => z.belegArt !== 'gutschrift').length },
      { name: 'Davon diesen Monat', wert: summe((z) => z.belegArt !== 'gutschrift' && String(z.datum).startsWith(monat)), zahl: eur.filter((z) => z.belegArt !== 'gutschrift' && String(z.datum).startsWith(monat)).length },
      { name: `Gutschriften ${jahr}`, wert: summe((z) => z.belegArt === 'gutschrift'), zahl: eur.filter((z) => z.belegArt === 'gutschrift').length },
    ], fremd: zeilen.filter((z) => z.waehrung !== 'EUR').length };
  }
  if (art === 'abos') {
    const je = new Map();
    for (const p of [...posten].sort((x, y) => String(x.eingang).localeCompare(String(y.eingang)))) {
      for (const b of p.betraege.filter((x) => RHYTHMUS[x.rhythmus] && ['laufend', 'abbuchung', 'rechnung'].includes(x.art))) {
        const k = vertragSchluessel(p, b), [rh, mon] = RHYTHMUS[b.rhythmus], alt = je.get(k);
        je.set(k, { ...basis(p), betrag: b.betrag, waehrung: b.waehrung, rhythmus: rh, proMonat: cent(b.betrag) / mon / 100, jahr: cent(b.betrag) * (12 / mon), seit: alt?.seit ?? (String(p.eingang ?? '').slice(0, 10) || null), kuendigen: alt?.kuendigen ?? null });
      }
      const f = p.fristen.find((x) => /kündig/i.test(`${x.grundlage ?? ''} ${x.was ?? ''}`));
      const ks = p.betraege.filter((x) => RHYTHMUS[x.rhythmus] && ['laufend', 'abbuchung', 'rechnung'].includes(x.art)).map((x) => vertragSchluessel(p, x));
      if (f) for (const k of new Set(ks)) if (je.has(k)) je.get(k).kuendigen = f.datum;
    }
    zeilen.push(...[...je.values()].map((z) => ({ ...z, proMonat: Math.round(z.proMonat * 100) / 100 })).sort((x, y) => y.proMonat - x.proMonat || String(x.aussteller).localeCompare(String(y.aussteller), 'de')));
    const eur = zeilen.filter((z) => z.waehrung === 'EUR' && !z.verdacht), mon = eur.reduce((s, z) => s + cent(z.proMonat), 0) / 100;
    const bald = zeilen.filter((z) => z.kuendigen && tageZwischen(h, z.kuendigen) >= 0 && tageZwischen(h, z.kuendigen) <= 60);
    return { art, name: t.name, heute: h, zeilen, summen: [
      { name: 'Je Monat', wert: mon, zahl: eur.length }, { name: 'Je Jahr', wert: eur.reduce((s, z) => s + z.jahr, 0) / 100, zahl: eur.length },
      { name: 'Kündigen in 60 Tagen', wert: null, zahl: bald.length, ton: bald.length ? 'o' : '' },
    ], fremd: zeilen.filter((z) => z.waehrung !== 'EUR').length };
  }
  for (const p of posten) {
    for (const f of p.fristen) zeilen.push({ ...basis(p), datum: f.datum, uhr: null, art: 'Frist', was: f.was, tage: tageZwischen(h, f.datum), stand: p.verdacht ? 'Verdacht' : ruhig(p) ? 'erledigt' : 'offen' });
    for (const x of p.termine) zeilen.push({ ...basis(p), datum: x.datum, uhr: x.uhr ?? null, art: 'Termin', was: x.ort ? `${x.was} (${x.ort})` : x.was, tage: tageZwischen(h, x.datum), stand: p.verdacht ? 'Verdacht' : ruhig(p) ? 'erledigt' : 'offen' });
  }
  zeilen.sort((x, y) => ((x.tage < 0) - (y.tage < 0)) || (x.tage < 0 ? y.datum.localeCompare(x.datum) : x.datum.localeCompare(y.datum)) || String(x.uhr ?? '').localeCompare(String(y.uhr ?? '')));
  const kommend = zeilen.filter((z) => z.tage >= 0 && z.stand === 'offen');
  return { art, name: t.name, heute: h, zeilen, summen: [
    { name: 'Nächste 7 Tage', wert: null, zahl: kommend.filter((z) => z.tage <= 7).length, ton: kommend.some((z) => z.tage <= 7) ? 'o' : '' },
    { name: 'Nächste 30 Tage', wert: null, zahl: kommend.filter((z) => z.tage <= 30).length }, { name: 'Vorbei', wert: null, zahl: zeilen.filter((z) => z.tage < 0).length },
  ], fremd: 0 };
}

export function tabellenZahlen(a = allesLesen()) {
  const r = tabelle('rechnungen', a), f = tabelle('fristen', a);
  return { rechnungen: r.summen[0].zahl, ueberfaellig: r.summen[1].zahl, belege: tabelle('belege', a).zeilen.length, abos: tabelle('abos', a).zeilen.length,
    fristen: f.zeilen.filter((z) => z.tage >= 0 && z.stand === 'offen').length, bald: f.summen[0].zahl };
}

const blatt = (art, d) => { const t = TABELLEN[art]; return { name: t.name, spalten: t.spalten.map(([, titel, art2]) => ({ titel, art: art2 })), zeilen: d.zeilen.map((z) => t.spalten.map(([k]) => (k === 'stand' && z.verdacht ? 'Verdacht' : k === 'stand' && z.vorgemerkt ? `${z.stand} (vorgemerkt)` : z[k] ?? null))), summe: art === 'abos' ? [t.spalten.findIndex(([k]) => k === 'proMonat')] : [] }; };
export async function xlsxDaten() {
  const { xlsx } = await import('./xlsx.mjs'), a = allesLesen(), d = Object.fromEntries(Object.keys(TABELLEN).map((k) => [k, tabelle(k, a)]));
  const uebersicht = { name: 'Übersicht', spalten: [{ titel: 'Tabelle', art: 'text' }, { titel: 'Was', art: 'text' }, { titel: 'Betrag', art: 'euro' }, { titel: 'Anzahl', art: 'ganz' }],
    zeilen: [...Object.values(d).flatMap((x) => x.summen.map((s) => [x.name, s.name, s.wert, s.zahl])), ['Stand', `Gerechnet am ${a.h.split('-').reverse().join('.')}, nur Euro, ohne Verdächtiges`, null, null]] };
  return xlsx([uebersicht, ...Object.keys(TABELLEN).map((k) => blatt(k, d[k]))], { titel: 'Tabellen der Post', autor: 'Bürohengst' });
}
export async function csvDaten(art) {
  const { csv } = await import('./xlsx.mjs'); if (!TABELLEN[art]) throw Object.assign(new Error('Diese Tabelle gibt es nicht.'), { code: 404 });
  const b = blatt(art, tabelle(art)); return csv(b.spalten, b.zeilen);
}
export const TABELLEN_DATEI = 'Tabellen.xlsx';
export async function tabellenDateiSchreiben({ immer = false } = {}) {
  const w = ablageOrt(); if (!existsSync(join(w, KORB)) && !immer) return null;
  const daten = await xlsxDaten(), ziel = join(w, TABELLEN_DATEI), t = join(w, `.${TABELLEN_DATEI}.${process.pid}-${randomBytes(4).toString('hex')}.neu`);
  mkdirSync(w, { recursive: true });
  try { writeFileSync(t, daten, { flag: 'wx' }); ersetzen(t, ziel); } catch (e) { rmSync(t, { force: true }); throw e; }
  return ziel;
}

const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
const datei = (res, daten, typ, name) => { res.writeHead(200, { 'Content-Type': typ, 'Content-Length': daten.length, 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}` }); res.end(daten); };
export async function tabellenApi(req, res, url, { eigeneSeite }) {
  const was = url.pathname.slice('/api/app/tabellen'.length).replace(/^\//, ''), q = url.searchParams, tag = heute();
  try {
    if (req.method === 'GET' && was === '') return json(res, tabelle(q.get('art') ?? 'rechnungen'));
    if (req.method === 'GET' && was === 'zahlen') return json(res, tabellenZahlen());
    if (req.method === 'GET' && was === 'xlsx') return datei(res, await xlsxDaten(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `Tabellen ${tag}.xlsx`);
    if (req.method === 'GET' && was === 'csv') { const art = q.get('art') ?? 'rechnungen'; return datei(res, Buffer.from(await csvDaten(art), 'utf8'), 'text/csv; charset=utf-8', `${TABELLEN[art]?.name ?? art} ${tag}.csv`); }
    if (req.method === 'POST' && was === 'sichern') {
      if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
      const o = await new Promise((ok) => { let t = ''; req.setEncoding('utf8'); req.on('data', (d) => { t += d; }); req.on('end', () => { try { ok(JSON.parse(t || '{}')); } catch { ok({}); } }); });
      const art = TABELLEN[o.art] ? o.art : 'rechnungen', xl = o.format === 'xlsx', w = downloads(); mkdirSync(w, { recursive: true });
      const stamm = `${xl ? 'Tabellen der Post' : TABELLEN[art].name} ${tag}`; let name = `${stamm}.${xl ? 'xlsx' : 'csv'}`, i = 2;
      while (existsSync(join(w, name))) name = `${stamm} ${i++}.${xl ? 'xlsx' : 'csv'}`;
      writeFileSync(join(w, name), xl ? await xlsxDaten() : Buffer.from(await csvDaten(art), 'utf8'), { flag: 'wx' });
      zeigen(join(w, name)); return json(res, { ok: true, name });
    }
    if (req.method === 'POST' && was === 'oeffnen') {
      if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
      const ziel = await tabellenDateiSchreiben({ immer: true }); const r = oeffnen(ziel); return json(res, { ok: true, probe: !!r.probe });
    }
    return json(res, { fehler: 'unbekannt' }, 404);
  } catch (e) { return json(res, { fehler: e.message }, Number.isInteger(e.code) ? e.code : 500); }
}
