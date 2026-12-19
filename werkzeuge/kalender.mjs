import { createHash } from 'node:crypto';
import { allesLesen } from './post.mjs';
import { webcalOeffnen } from './plattform.mjs';

export const ZEITZONE = 'Europe/Vienna';
const CRLF = '\r\n';
const TERMIN_MINUTEN = 60;
export const ERINNERUNG = '-PT15H';

export const maskieren = (t) => String(t ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\r\n?/g, '\n')
  .replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
export function falten(zeile) {
  let aus = '', n = 0;
  for (const z of zeile) {
    const b = Buffer.byteLength(z);
    if (n + b > 75) { aus += `${CRLF} `; n = 1; }
    aus += z; n += b;
  }
  return aus;
}
const zeile = (name, wert, parameter = '') => falten(`${name}${parameter}:${wert}`);

const teile = (d) => d.split('-').map(Number);
export const kompakt = (d) => d.replaceAll('-', '');
export function tagPlus(d, n) {
  const [j, m, t] = teile(d), x = new Date(Date.UTC(j, m - 1, t + n));
  return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}-${String(x.getUTCDate()).padStart(2, '0')}`;
}
export function zeitPlus(d, uhr, minuten) {
  const [j, m, t] = teile(d), [h, mi] = uhr.split(':').map(Number), x = new Date(Date.UTC(j, m - 1, t, h, mi + minuten));
  return { datum: `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}-${String(x.getUTCDate()).padStart(2, '0')}`,
    uhr: `${String(x.getUTCHours()).padStart(2, '0')}:${String(x.getUTCMinutes()).padStart(2, '0')}` };
}
const ortszeit = (d, uhr) => `${kompakt(d)}T${uhr.replace(':', '')}00`;
const utcStempel = (jetzt) => jetzt.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

const ruhig = (p) => p.stand === 'erledigt' || p.stand === 'abgelegt';
export function eintraege(posten) {
  const aus = [];
  for (const p of posten) {
    if (p.lose || p.verdacht || p.art === 'betrug' || p.doppelt || ruhig(p)) continue;
    const basis = p.sha256 ?? `${p.ordner}/${p.id}`, nummern = new Map(), schon = new Set();
    const fuer = [...(p.fristen ?? []).map((x) => ({ art: 'frist', ...x })), ...(p.termine ?? []).map((x) => ({ art: 'termin', ...x }))];
    for (const e of fuer) {
      if (!e.datum) continue;
      const gleich = `${e.art}|${e.was}|${e.datum}|${e.uhr ?? ''}`; if (schon.has(gleich)) continue; schon.add(gleich);
      const k = `${e.art}|${e.was}`, nr = nummern.get(k) ?? 0; nummern.set(k, nr + 1);
      const uid = `${createHash('sha256').update([basis, e.art, e.was, nr].join('\u0000')).digest('hex').slice(0, 32)}@buerohengst.localhost`;
      aus.push({ uid, art: e.art, was: e.was, datum: e.datum, uhr: e.uhr ?? null, ort: e.ort ?? null, grundlage: e.grundlage ?? null, titel: p.titel, absender: p.absender ?? null });
    }
  }
  return aus.sort((a, b) => a.datum.localeCompare(b.datum) || (a.uhr ?? '').localeCompare(b.uhr ?? '') || a.was.localeCompare(b.was, 'de') || a.uid.localeCompare(b.uid));
}

const ZEITZONE_BLOCK = [
  'BEGIN:VTIMEZONE', `TZID:${ZEITZONE}`,
  'BEGIN:STANDARD', 'DTSTART:19701025T030000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'BEGIN:DAYLIGHT', 'DTSTART:19700329T020000', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'END:VTIMEZONE'];

function ereignis(e, stempel) {
  const beschreibung = [e.grundlage, e.titel && `Schriftstück: ${e.titel}${e.absender ? ` (${e.absender})` : ''}`].filter(Boolean).join('\n');
  const z = ['BEGIN:VEVENT', zeile('UID', e.uid), zeile('DTSTAMP', stempel)];
  if (e.art === 'termin' && e.uhr) {
    const ende = zeitPlus(e.datum, e.uhr, TERMIN_MINUTEN);
    z.push(zeile('DTSTART', ortszeit(e.datum, e.uhr), `;TZID=${ZEITZONE}`), zeile('DTEND', ortszeit(ende.datum, ende.uhr), `;TZID=${ZEITZONE}`));
  } else z.push(zeile('DTSTART', kompakt(e.datum), ';VALUE=DATE'), zeile('DTEND', kompakt(tagPlus(e.datum, 1)), ';VALUE=DATE'));
  z.push(zeile('SUMMARY', maskieren(e.art === 'frist' ? `Frist: ${e.was}${e.absender ? ` – ${e.absender}` : ''}` : e.was)));
  if (e.ort) z.push(zeile('LOCATION', maskieren(e.ort)));
  if (beschreibung) z.push(zeile('DESCRIPTION', maskieren(beschreibung)));
  z.push(zeile('CATEGORIES', e.art === 'frist' ? 'Frist' : 'Termin'));
  if (e.art === 'frist') z.push('TRANSP:TRANSPARENT', 'BEGIN:VALARM', 'ACTION:DISPLAY', zeile('DESCRIPTION', maskieren(`Morgen fällig: ${e.was}`)), `TRIGGER:${ERINNERUNG}`, 'END:VALARM');
  z.push('END:VEVENT');
  return z;
}
export function kalenderText({ posten = allesLesen().posten, jetzt = new Date() } = {}) {
  const stempel = utcStempel(jetzt);
  const kopf = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Buerohengst//Fristen und Termine//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    zeile('X-WR-CALNAME', maskieren('Bürohengst: Fristen und Termine')), `X-WR-TIMEZONE:${ZEITZONE}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H', ...ZEITZONE_BLOCK];
  return [...kopf, ...eintraege(posten).flatMap((e) => ereignis(e, stempel)), 'END:VCALENDAR'].join(CRLF) + CRLF;
}

const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
export async function kalenderApi(req, res, url, { vonHier }) {
  try {
    if (url.pathname.endsWith('/kalender.ics')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, { fehler: 'Nur GET' }, 405);
      const t = kalenderText();
      res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Disposition': 'inline; filename="buerohengst-fristen.ics"', 'Content-Length': Buffer.byteLength(t) });
      return res.end(req.method === 'HEAD' ? undefined : t);
    }
    if (req.method !== 'POST') return json(res, { fehler: 'Nur POST' }, 405);
    if (!vonHier(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
    const host = String(req.headers.host ?? '');
    return json(res, { ok: true, ...webcalOeffnen(`webcal://${host}/api/app/post/kalender.ics`) });
  } catch (e) { return json(res, { fehler: e.message }, Number.isInteger(e.code) ? e.code : 400); }
}
