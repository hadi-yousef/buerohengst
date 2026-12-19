import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { euro, tageZwischen } from '../public/post-zeit.js';
import { ARTEN, KORB, ablageOrt, absenderSchluessel, allesLesen, eintragen, heute, jsonLesen, jsonSchreiben, nameOk, ordnerNeu, ordnerPfad, postenOrt, protokollieren, verschieben } from './post.mjs';

export const FARBEN = ['blau', 'lila', 'orange', 'gruen', 'gelb', 'grau'];
const RUHIG = ['erledigt', 'abgelegt'];
const fehler = (text, code) => Object.assign(new Error(text), { code });
const wort = (x, n = 60) => (typeof x === 'string' && x.trim() ? x.trim().replace(/\s+/g, ' ').slice(0, n) : null);
const woerter = (l, n = 20) => [...new Set((Array.isArray(l) ? l : []).map((x) => wort(x)).filter(Boolean))].slice(0, n);
const cent = (b) => Math.round(b * 100);

const STICHWORT = [
  ['geschaeftszahl', 'Geschäftszahl', String.raw`Gesch(?:ä|ae)ftszahl|Aktenzeichen|Aktenzahl|Az\.|GZ|Zahl`],
  ['rechnung', 'Rechnungsnummer', String.raw`Rechnungs-?(?:nummer|nr\.?)|Rechnung\s+Nr\.?|Re\.?-?Nr\.?`],
  ['vertrag', 'Vertragsnummer', String.raw`Vertrags-?(?:nummer|nr\.?)|Polizzen-?(?:nummer|nr\.?)|Polizze\s+Nr\.?|Kunden-?(?:nummer|nr\.?)`],
  ['steuer', 'Steuernummer', String.raw`Steuernummer|St\.?-?Nr\.?`],
];
const MIT_STICHWORT = new RegExp(`(?<![\\p{L}])(${STICHWORT.map((x) => x[2]).join('|')})(?![\\p{L}])[\\s.:#]*(?:Nr\\.?\\s*)?([A-Z0-9][A-Z0-9\\-/.]{2,28}[A-Z0-9])`, 'giu');
const MUSTER = /\b([A-Z]{1,4}-\d{2,6}[-/]\d{2,8})\b/g;
const DATUM = /^\d{1,4}[.-]\d{1,2}[.-]\d{1,4}$/;
const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/;
export const nummerSchluessel = (n) => String(n ?? '').toUpperCase().replace(/\s+/g, '');
const taugt = (v) => (v.match(/\d/g) ?? []).length >= 4 && !DATUM.test(v) && !IBAN.test(nummerSchluessel(v)) && !/^\d{4}$/.test(v);
export function nummern(t) {
  const aus = new Map(), zeilen = String(t ?? '').split(/\r?\n/);
  for (const z of zeilen) for (const m of z.matchAll(MIT_STICHWORT)) {
    const art = STICHWORT.find(([, , r]) => new RegExp(`^(?:${r})$`, 'iu').test(m[1])) ?? STICHWORT[0], v = m[2];
    if (taugt(v) && !aus.has(nummerSchluessel(v))) aus.set(nummerSchluessel(v), { nummer: v, art: art[0], name: art[1], stelle: z.trim().slice(0, 200) });
  }
  for (const z of zeilen) for (const m of z.matchAll(MUSTER)) if (taugt(m[1]) && !aus.has(nummerSchluessel(m[1]))) aus.set(nummerSchluessel(m[1]), { nummer: m[1], art: 'kennung', name: 'Nummer', stelle: z.trim().slice(0, 200) });
  return [...aus.values()];
}
const textVon = (p) => [p.titel, p.worum, p._text].filter(Boolean).join('\n');
const zeileMit = (t, w) => String(t ?? '').split(/\r?\n/).find((z) => z.toLowerCase().includes(w.toLowerCase()))?.trim().slice(0, 200) ?? null;
const schluesselVon = (p) => [p.absender_zeile, p.absender].map(absenderSchluessel).filter((k) => k.length >= 3);

function aktenInfo(a) {
  const w = ablageOrt(), info = new Map();
  for (const o of a.ordner) if (o.akte) info.set(o.name, jsonLesen(join(w, o.name, 'ordner.json')) ?? {});
  return info;
}
const neinListe = () => woerter(jsonLesen(join(ablageOrt(), '.akten.json'))?.nein, 500).map(nummerSchluessel);
function roh(p) { return p.lose ? null : jsonLesen(join(ablageOrt(), p.ordner, p.id, 'posten.json')); }

function steckbrief(name, info, drin, h) {
  const zaehlt = (p) => !p.verdacht && !p.doppelt, aktiv = (p) => !RUHIG.includes(p.stand);
  const kurz = (p) => ({ ordner: p.ordner, id: p.id, titel: p.titel });
  const fristen = [];
  for (const p of drin) {
    if (!zaehlt(p) || !aktiv(p)) continue;
    for (const f of p.fristen) fristen.push({ art: 'frist', was: f.was, datum: f.datum, tage: tageZwischen(h, f.datum), uhr: null, posten: kurz(p), entwurf: p.entwurf });
    for (const t of p.termine) if (tageZwischen(h, t.datum) >= 0) fristen.push({ art: 'termin', was: t.was, datum: t.datum, tage: tageZwischen(h, t.datum), uhr: t.uhr, posten: kurz(p), entwurf: false });
    for (const b of p.betraege) if (b.art === 'rechnung' && b.faellig && !b.monatlich) fristen.push({ art: 'zahlung', was: `${b.was} ${euro(b.betrag, b.waehrung)}`, datum: b.faellig, tage: tageZwischen(h, b.faellig), uhr: null, posten: kurz(p), entwurf: false });
  }
  fristen.sort((x, y) => x.datum.localeCompare(y.datum) || (x.uhr ?? '').localeCompare(y.uhr ?? ''));
  const beteiligte = new Map();
  for (const p of [...drin].sort((x, y) => x.eingang.localeCompare(y.eingang))) {
    if (p.verdacht || !p.absender) continue;
    const k = schluesselVon(p)[0] ?? p.absender.toLowerCase(), b = beteiligte.get(k);
    if (b) b.zahl += 1; else beteiligte.set(k, { name: p.absender_zeile && p.absender_zeile.length <= 60 && !p.absender_zeile.includes('@') ? p.absender_zeile : p.absender, art: p.art, artName: p.art ? ARTEN[p.art] : null, zahl: 1 });
  }
  const betraege = [], verdaechtig = drin.filter((p) => p.verdacht).length;
  for (const p of drin) if (zaehlt(p)) for (const b of p.betraege) betraege.push({ was: b.was, art: b.art, betrag: b.betrag, cent: cent(b.betrag), waehrung: b.waehrung, faellig: b.faellig, offen: b.art === 'rechnung' && !!b.faellig && !b.monatlich && aktiv(p), posten: kurz(p) });
  const eur = betraege.filter((b) => b.waehrung === 'EUR' && b.art !== 'gutschrift');
  const summe = { cent: eur.reduce((s, b) => s + b.cent, 0), offenCent: eur.filter((b) => b.offen).reduce((s, b) => s + b.cent, 0), zahl: eur.length, fremd: betraege.length - eur.length - betraege.filter((b) => b.art === 'gutschrift').length, ohneVerdacht: verdaechtig };
  const eintraege = [...drin].sort((x, y) => y.eingang.localeCompare(x.eingang) || x.id.localeCompare(y.id, 'de')).map((p) => ({ ordner: p.ordner, id: p.id, titel: p.titel, absender: p.absender, art: p.art, quelle: p.quelle, konto: p.konto,
    eingang: p.eingang, stand: p.stand, lose: p.lose, verdacht: !!p.verdacht, doppelt: !!p.doppelt, entwurf: p.entwurf, akte_von: p.akte_von ?? null,
    betraege: p.betraege.map((b) => ({ was: b.was, art: b.art, betrag: b.betrag, waehrung: b.waehrung })), fristen: p.fristen.map((f) => ({ was: f.was, datum: f.datum, tage: tageZwischen(h, f.datum) })) }));
  const seit = (/^\d{4}-\d{2}-\d{2}$/.test(info.seit ?? '') ? info.seit : null) ?? drin.reduce((m, p) => (!m || p.eingang.slice(0, 10) < m ? p.eingang.slice(0, 10) : m), null);
  return { name, farbe: FARBEN.includes(info.farbe) ? info.farbe : 'blau', beschreibung: wort(info.beschreibung, 160), seit, zahl: drin.length, nummern: woerter(info.nummern), schlagwoerter: woerter(info.schlagwoerter),
    naechster: fristen.find((f) => f.tage >= 0) ?? fristen[0] ?? null, fristen, beteiligte: [...beteiligte.values()], betraege, summe, posten: eintraege };
}

function pruefen(p, akte) {
  const t = textVon(p), g = [];
  const eigen = new Map(nummern(t).map((n) => [nummerSchluessel(n.nummer), n]));
  for (const k of akte.nummern.keys()) if (eigen.has(k)) { const e = eigen.get(k); g.push({ art: 'nummer', text: `gleiche ${e.name}`, fund: e.nummer, stelle: e.stelle }); break; }
  const ks = schluesselVon(p), b = ks.map((k) => akte.absender.get(k)).find(Boolean);
  if (b) g.push({ art: 'absender', text: `gleicher Absender wie in der Akte`, fund: b, stelle: null });
  let sw = 0;
  for (const w of akte.schlagwoerter) { if (sw >= 2) break; if (t.toLowerCase().includes(w.toLowerCase())) { g.push({ art: 'schlagwort', text: 'im Text steht', fund: w, stelle: zeileMit(t, w) }); sw += 1; } }
  const punkte = g.reduce((s, x) => s + (x.art === 'nummer' ? 3 : 1), 0);
  return { punkte, gruende: g };
}

export function aktenLesen() {
  const a = allesLesen(), h = a.h, info = aktenInfo(a), alle = [];
  for (const p of a.posten) { const r = roh(p); p.akte_von = r && nameOk(r.akte_von) ? r.akte_von : null; p.akten_nein = woerter(r?.akten_nein, 50); }
  const merkmale = new Map();
  for (const [name, i] of info) {
    const drin = a.posten.filter((p) => p.ordner === name), n = new Map();
    for (const x of woerter(i.nummern)) n.set(nummerSchluessel(x), { nummer: x, name: 'Nummer' });
    for (const p of drin) if (!p.verdacht) for (const x of nummern(textVon(p))) if (!n.has(nummerSchluessel(x.nummer))) n.set(nummerSchluessel(x.nummer), x);
    const abs = new Map(); for (const p of drin) if (!p.verdacht) for (const k of schluesselVon(p)) abs.set(k, p.absender ?? k);
    merkmale.set(name, { nummern: n, absender: abs, schlagwoerter: woerter(i.schlagwoerter) });
    alle.push(steckbrief(name, i, drin, h));
  }
  const frei = a.posten.filter((p) => !p.lose && !info.has(p.ordner) && !p.verdacht && !p.doppelt);
  const vorschlaege = [];
  for (const p of frei) {
    let best = null;
    for (const [name, m] of merkmale) {
      if (p.akten_nein.includes(name)) continue;
      const r = pruefen(p, m); if (r.punkte >= 2 && (!best || r.punkte > best.punkte)) best = { akte: name, ...r };
    }
    if (best) vorschlaege.push({ ordner: p.ordner, id: p.id, titel: p.titel, absender: p.absender, eingang: p.eingang, quelle: p.quelle, konto: p.konto, art: p.art,
      akte: best.akte, punkte: best.punkte, gruende: best.gruende, andere: [...info.keys()].filter((n) => n !== best.akte).sort((x, y) => x.localeCompare(y, 'de')) });
  }
  vorschlaege.sort((x, y) => y.eingang.localeCompare(x.eingang) || y.punkte - x.punkte);
  const inAkte = new Set([...merkmale.values()].flatMap((m) => [...m.nummern.keys()])), nein = new Set(neinListe()), je = new Map();
  for (const p of frei) for (const n of nummern(textVon(p))) {
    const k = nummerSchluessel(n.nummer); if (inAkte.has(k) || nein.has(k)) continue;
    if (!je.has(k)) je.set(k, { n, posten: [] }); if (!je.get(k).posten.some((x) => x.id === p.id && x.ordner === p.ordner)) je.get(k).posten.push(p);
  }
  const neu = [...je.entries()].filter(([, v]) => v.posten.length >= 2).map(([, { n, posten }]) => {
    const l = [...posten].sort((x, y) => y.eingang.localeCompare(x.eingang)), titel = String(l[0].titel ?? '').replace(n.nummer, '').replace(/[\s,·–-]+$/, '').trim();
    const name = (titel || l[0].absender || n.nummer).replace(/[\\/:]+/g, '-').replace(/\s+/g, ' ').slice(0, 80).trim();
    return { nummer: n.nummer, name, gruende: [{ art: 'nummer', text: `${l.length} Schriftstücke tragen dieselbe ${n.name}`, fund: n.nummer, stelle: n.stelle }],
      posten: l.map((p) => ({ ordner: p.ordner, id: p.id, titel: p.titel, absender: p.absender, eingang: p.eingang })) };
  }).sort((x, y) => y.posten[0].eingang.localeCompare(x.posten[0].eingang));
  alle.sort((x, y) => (x.naechster ? 0 : 1) - (y.naechster ? 0 : 1) || (x.naechster?.datum ?? '').localeCompare(y.naechster?.datum ?? '') || x.name.localeCompare(y.name, 'de'));
  return { heute: h, akten: alle, vorschlaege, neu };
}

function istAkte(name) { const p = ordnerPfad(name); return !!p && jsonLesen(join(p, 'ordner.json'))?.art === 'akte'; }
function postenJson(ordner, id) {
  const o = postenOrt(ordner, id); if (!o) throw fehler('Das Schriftstück gibt es nicht mehr.', 404);
  if (o.lose) throw fehler('Bürohengst hat dieses Schriftstück noch nicht gelesen.', 409);
  const d = join(o.pfad, 'posten.json'), r = jsonLesen(d); if (!r) throw fehler('posten.json ist nicht lesbar.', 409);
  return { d, r, pfad: o.pfad };
}
export function aktePruefen({ farbe, beschreibung, nummern: n, schlagwoerter }) {
  return { art: 'akte', farbe: FARBEN.includes(farbe) ? farbe : 'blau', ...(wort(beschreibung, 160) ? { beschreibung: wort(beschreibung, 160) } : {}), seit: heute(), nummern: woerter(n), schlagwoerter: woerter(schlagwoerter) };
}
export function akteNeu({ name, posten = [], ...rest }, wer = 'Nutzer') {
  const n = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (n === KORB) throw fehler('Der Eingangskorb kann keine Akte sein.', 400);
  const { id } = ordnerNeu(n, { wer });
  writeFileSync(join(ablageOrt(), id, 'ordner.json'), `${JSON.stringify(aktePruefen(rest), null, 2)}\n`);
  protokollieren({ wer, was: 'akte-neu', ordner: id });
  const gelegt = [], fehlt = [];
  for (const w of (Array.isArray(posten) ? posten : []).slice(0, 50)) { try { gelegt.push(zuordnen({ ordner: w?.ordner, id: w?.id, akte: id }, wer)); } catch (e) { fehlt.push({ ordner: w?.ordner ?? null, id: w?.id ?? null, fehler: e.message }); } }
  return { name: id, gelegt, fehlt };
}
export function zuordnen({ ordner, id, akte }, wer = 'Nutzer') {
  if (!istAkte(akte)) throw fehler('Diese Akte gibt es nicht.', 404);
  if (ordner === akte) return { ordner, id, von: null };
  postenJson(ordner, id);
  const r = verschieben(ordner, id, akte, wer);
  const { d, r: j } = postenJson(r.ordner, r.id);
  j.akte_von = ordner; j.akten_nein = woerter(j.akten_nein).filter((x) => x !== akte);
  jsonSchreiben(d, j); eintragen(join(ablageOrt(), r.ordner, r.id), wer, `in die Akte „${akte}“ gelegt (Rückweg nach „${ordner}“)`);
  protokollieren({ wer, was: 'akte-zuordnen', von: ordner, nach: akte, id: r.id });
  return { ordner: r.ordner, id: r.id, von: ordner };
}
export function nein({ ordner, id, akte }, wer = 'Nutzer') {
  if (!nameOk(akte)) throw fehler('Welche Akte?', 400);
  const { d, r, pfad } = postenJson(ordner, id);
  r.akten_nein = [...new Set([...woerter(r.akten_nein), akte])]; jsonSchreiben(d, r);
  eintragen(pfad, wer, `gehört nicht zur Akte „${akte}“`); protokollieren({ wer, was: 'akte-nein', ordner, id, akte });
  return { ok: true };
}
export function neuNein({ nummer }, wer = 'Nutzer') {
  const k = nummerSchluessel(nummer); if (!k) throw fehler('Welche Nummer?', 400);
  const f = join(ablageOrt(), '.akten.json'), alt = jsonLesen(f) ?? {};
  mkdirSync(ablageOrt(), { recursive: true }); jsonSchreiben(f, { ...alt, nein: [...new Set([...neinListe(), k])] });
  protokollieren({ wer, was: 'akte-neu-nein', nummer: k });
  return { ok: true };
}
export function zurueck({ ordner, id }, wer = 'Nutzer') {
  if (!istAkte(ordner)) throw fehler('Das liegt nicht in einer Akte.', 409);
  const { r: j } = postenJson(ordner, id);
  const von = nameOk(j.akte_von) && ordnerPfad(j.akte_von) && !istAkte(j.akte_von) ? j.akte_von : existsSync(join(ablageOrt(), KORB)) ? KORB : null;
  if (!von) throw fehler('Der Ordner, aus dem es kam, ist weg.', 409);
  const r = verschieben(ordner, id, von, `${wer} (Rückweg)`);
  const { d, r: k } = postenJson(r.ordner, r.id);
  delete k.akte_von; k.akten_nein = [...new Set([...woerter(k.akten_nein), ordner])]; jsonSchreiben(d, k);
  protokollieren({ wer, was: 'akte-zurueck', von: ordner, nach: von, id: r.id });
  return { ordner: r.ordner, id: r.id, akte: ordner };
}

export async function aktenApi(req, res, was, q, { eigeneSeite, json, jsonVon }) {
  if (req.method === 'GET' || req.method === 'HEAD') return was === '' ? json(res, aktenLesen()) : json(res, { fehler: 'unbekannt' }, 404);
  if (req.method !== 'POST') return json(res, { fehler: 'Nur GET oder POST' }, 405);
  if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
  const o = await jsonVon(req);
  if (was === 'neu') return json(res, akteNeu(o));
  if (was === 'zuordnen') return json(res, zuordnen(o));
  if (was === 'nein') return json(res, nein(o));
  if (was === 'neu-nein') return json(res, neuNein(o));
  if (was === 'zurueck') return json(res, zurueck(o));
  return json(res, { fehler: 'unbekannt' }, 404);
}
