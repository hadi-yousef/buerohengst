import tls from 'node:tls';
import net from 'node:net';

export const ANBIETER = {
  gmail: { name: 'Gmail', host: 'imap.gmail.com', port: 993, hilfe: 'https://myaccount.google.com/apppasswords' },
  icloud: { name: 'iCloud-Mail', host: 'imap.mail.me.com', port: 993, hilfe: 'https://account.apple.com' },
};

const MONATE = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const GRUPPE_GROESSEN = 100;
const GRUPPE_MAILS = 20;
const PAKET_BYTES = 30e6;
const ZEILE_MAX = 8e6;
const LOGOUT_LIMIT_MS = 5000;

export function utf7Kodieren(name) {
  return String(name).replace(/&/g, '&-').replace(/[^\x20-\x7e]+/g, (lauf) =>
    `&${Buffer.from(lauf, 'utf16le').swap16().toString('base64').replace(/=+$/, '').replace(/\//g, ',')}-`);
}
export function utf7Dekodieren(name) {
  return String(name).replace(/&([^-]*)-/g, (voll, b64) => {
    if (b64 === '') return '&';
    if (!/^[A-Za-z0-9+,]+$/.test(b64)) return voll;
    const bytes = Buffer.from(b64.replace(/,/g, '/'), 'base64');
    return bytes.length % 2 ? voll : bytes.swap16().toString('utf16le');
  });
}

const FETCH_ATTRIBUT = /^(?:UID|RFC822\.SIZE|INTERNALDATE|FLAGS|ENVELOPE|BODYSTRUCTURE|BODY\.PEEK\[[A-Z0-9.]*\])$/i;
export function befehlPruefen(zeile) {
  const z = String(zeile);
  if (/[\r\n\0]/.test(z)) throw new Error('Gesperrt: Steuerzeichen im Befehl.');
  const w = z.split(' '), v = w[0].toUpperCase();
  const nein = (was) => { throw new Error(`Gesperrt: Der Befehl ${was} ist nicht erlaubt (Bürohengst liest Mails nur).`); };
  if (v === 'CAPABILITY' || v === 'NOOP' || v === 'LOGOUT') { if (w.length > 1) nein(v); return; }
  if (v === 'LOGIN' || v === 'LIST' || v === 'EXAMINE') return;
  if (v === 'UID') {
    const u = (w[1] ?? '').toUpperCase();
    if (u === 'SEARCH') { if (!/^UID SEARCH [A-Za-z0-9 :*,-]+$/i.test(z)) nein('UID SEARCH mit diesen Angaben'); return; }
    if (u === 'FETCH') {
      const m = /^UID FETCH [0-9:,*]+ \(([^()]*)\)$/i.exec(z);
      if (!m || !m[1].split(' ').every((a) => FETCH_ATTRIBUT.test(a))) nein('UID FETCH mit diesen Angaben');
      return;
    }
    nein(`UID ${u}`.trim());
  }
  nein(v);
}

const brauchtLiteral = (s) => /[\r\n\0\u0080-￿]/.test(s);
const quoten = (s) => `"${s.replace(/[\\"]/g, '\\$&')}"`;
const wert = (text) => ({ text: String(text) });

const ENDE = Symbol('ende'), ZU = Symbol('zu');
function zerlegen(teile) {
  let ti = 0, p = 0;
  const lesen = () => {
    for (;;) {
      const t = teile[ti];
      if (t === undefined) return ENDE;
      if (typeof t !== 'string') { ti++; p = 0; return t.lit; }
      while (p < t.length && t[p] === ' ') p++;
      if (p >= t.length) { ti++; p = 0; continue; }
      const c = t[p];
      if (c === '(') { p++; const l = []; for (;;) { const v = lesen(); if (v === ENDE || v === ZU) return l; l.push(v); } }
      if (c === ')') { p++; return ZU; }
      if (c === '"') {
        let q = p + 1, s = '';
        while (q < t.length && t[q] !== '"') { if (t[q] === '\\' && q + 1 < t.length) q++; s += t[q++]; }
        p = q + 1; return s;
      }
      let q = p;
      while (q < t.length) {
        const ch = t[q];
        if (ch === '[') { const e = t.indexOf(']', q); q = e < 0 ? t.length : e + 1; continue; }
        if (ch === ' ' || ch === '(' || ch === ')' || ch === '"') break;
        q++;
      }
      const a = t.slice(p, q); p = q; return a;
    }
  };
  const aus = [];
  for (;;) { const v = lesen(); if (v === ENDE) break; if (v !== ZU) aus.push(v); }
  return aus;
}

function datumIso(s) {
  const m = /^\s*(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/.exec(String(s ?? ''));
  if (!m) return null;
  const mon = MONATE.findIndex((x) => x.toLowerCase() === m[2].toLowerCase());
  if (mon < 0) return null;
  const t = Date.UTC(+m[3], mon, +m[1], +m[4], +m[5], +m[6]) - (m[7] === '-' ? -1 : 1) * (+m[8] * 60 + +m[9]) * 60000;
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}
function datumImap(tag) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(tag));
  if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) throw new Error('Das Datum „seit“ muss JJJJ-MM-TT sein.');
  return `${+m[3]}-${MONATE[+m[2] - 1]}-${m[1]}`;
}

function suchtreffer(ungetaggt) {
  const uids = [];
  for (const a of ungetaggt) {
    const t = a.art === 'un' && typeof a.teile[0] === 'string' ? a.teile[0] : '';
    const m = /^\* SEARCH((?: \d+)*)\s*$/i.exec(t);
    if (m) for (const n of m[1].split(' ')) if (n) uids.push(+n);
  }
  return uids;
}
function fetchAntworten(ungetaggt) {
  const aus = [];
  for (const a of ungetaggt) {
    if (a.art !== 'un') continue;
    const t = zerlegen(a.teile);
    if (t[0] !== '*' || String(t[2]).toUpperCase() !== 'FETCH' || !Array.isArray(t[3])) continue;
    const l = t[3], x = {};
    for (let i = 0; i + 1 < l.length; i += 2) x[String(l[i]).toUpperCase()] = l[i + 1];
    const uid = Number(x.UID);
    if (!Number.isInteger(uid) || uid < 1) continue;
    const schluessel = Object.keys(x).find((k) => k.startsWith('BODY['));
    let roh = schluessel ? x[schluessel] : null;
    if (typeof roh === 'string') roh = roh.toUpperCase() === 'NIL' ? null : Buffer.from(roh, 'latin1');
    aus.push({ uid, groesse: x['RFC822.SIZE'] != null && /^\d+$/.test(String(x['RFC822.SIZE'])) ? Number(x['RFC822.SIZE']) : null, datum: datumIso(x.INTERNALDATE), roh: Buffer.isBuffer(roh) ? roh : null });
  }
  return aus;
}

function netzFehler(e) {
  const c = String(e?.code ?? '');
  if (/^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ECONNRESET|ETIMEDOUT|EPIPE|ENETDOWN)$/.test(c)) return new Error('Server nicht erreichbar.');
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|HOSTNAME_MISMATCH|ERR_TLS_CERT/.test(c)) return new Error('Das Zertifikat des Servers ist nicht vertrauenswürdig.');
  if (/^ERR_SSL|^ERR_TLS/.test(c)) return new Error('Die sichere Verbindung zum Server ist fehlgeschlagen.');
  return new Error(`Verbindungsfehler${c ? ` (${c})` : ''}.`);
}

class Sitzung {
  constructor(zugang, groessteMail = 25e6) {
    const z = zugang ?? {};
    if (!z.host || !z.benutzer || !z.passwort) throw new Error('Zugang unvollständig: Server, Benutzer und Passwort werden gebraucht.');
    this.z = z; this.limit = z.zeitlimitMs ?? 60000; this.literalMax = groessteMail + 1e6;
    this.puf = Buffer.alloc(0); this.stuecke = []; this.laenge = 0; this.erwartet = null; this.teile = [];
    this.warteschlange = []; this.wartet = null; this.fehler = null; this.timer = null; this.zaehler = 0;
    const port = z.port ?? 993;
    this.socket = z.tls === false ? net.connect({ host: z.host, port }) : tls.connect({ host: z.host, port, ...(net.isIP(z.host) ? {} : { servername: z.host }), ...(z.ca ? { ca: z.ca } : {}) });
    this.socket.on('data', (d) => this.#daten(d));
    this.socket.on('error', (e) => this.#abbruch(netzFehler(e)));
    this.socket.on('close', () => this.#abbruch(new Error('Der Server hat die Verbindung beendet.')));
  }
  #uhr() {
    clearTimeout(this.timer);
    if (this.wartet) this.timer = setTimeout(() => this.#abbruch(new Error('Zeitüberschreitung: Der Server antwortet nicht.')), this.limit);
  }
  #abbruch(e) {
    if (!this.fehler) this.fehler = e;
    clearTimeout(this.timer);
    this.socket.destroy();
    if (this.wartet) { const w = this.wartet; this.wartet = null; w.nein(this.fehler); }
  }
  zu() { clearTimeout(this.timer); this.socket.destroy(); }
  #daten(d) {
    if (this.erwartet !== null) { this.stuecke.push(d); this.laenge += d.length; }
    else this.puf = this.puf.length ? Buffer.concat([this.puf, d]) : d;
    if (this.wartet) this.#uhr();
    try { this.#verarbeiten(); } catch (e) { this.#abbruch(e); }
  }
  #verarbeiten() {
    for (;;) {
      if (this.erwartet !== null) {
        if (this.laenge < this.erwartet) return;
        const alles = this.stuecke.length === 1 ? this.stuecke[0] : Buffer.concat(this.stuecke);
        this.teile.push({ lit: alles.subarray(0, this.erwartet) });
        this.puf = alles.subarray(this.erwartet);
        this.stuecke = []; this.laenge = 0; this.erwartet = null;
        continue;
      }
      const i = this.puf.indexOf('\r\n');
      if (i < 0) { if (this.puf.length > ZEILE_MAX) throw new Error('Unerwartete Antwort des Servers (Zeile zu lang).'); return; }
      const zeile = this.puf.subarray(0, i).toString('latin1');
      const rest = this.puf.subarray(i + 2);
      const m = /\{(\d+)\}$/.exec(zeile);
      if (m) {
        const n = +m[1];
        if (n > this.literalMax) throw new Error('Der Server schickt mehr Daten als erlaubt.');
        this.teile.push(zeile.slice(0, m.index));
        this.erwartet = n; this.stuecke = [rest]; this.laenge = rest.length; this.puf = Buffer.alloc(0);
        continue;
      }
      this.teile.push(zeile);
      this.puf = rest;
      const teile = this.teile; this.teile = [];
      this.#fertig(teile);
    }
  }
  #fertig(teile) {
    const k = typeof teile[0] === 'string' ? teile[0] : '';
    let a;
    if (k.startsWith('+')) a = { art: 'fort', teile };
    else if (k.startsWith('*')) a = { art: 'un', teile, text: k };
    else {
      const m = /^(\S+) (OK|NO|BAD)(?: (.*))?$/i.exec(k);
      a = m ? { art: 'tag', tag: m[1], status: m[2].toUpperCase(), text: m[3] ?? '', teile } : { art: 'un', teile, text: k };
    }
    if (this.wartet) { const w = this.wartet; this.wartet = null; clearTimeout(this.timer); w.ok(a); }
    else this.warteschlange.push(a);
  }
  antwort() {
    if (this.warteschlange.length) return Promise.resolve(this.warteschlange.shift());
    if (this.fehler) return Promise.reject(this.fehler);
    return new Promise((ok, nein) => { this.wartet = { ok, nein }; this.#uhr(); });
  }
  #senden(buf) { this.socket.write(buf); }
  async befehl(...teile) {
    if (this.fehler) throw this.fehler;
    befehlPruefen(teile.map((t) => (typeof t === 'string' ? t : '""')).join(''));
    const tag = `A${String(++this.zaehler).padStart(3, '0')}`;
    const ungetaggt = [];
    const ende = (a) => ({ status: a.status, text: a.text, ungetaggt });
    let zeile = `${tag} `;
    for (const t of teile) {
      if (typeof t === 'string') { zeile += t; continue; }
      if (!brauchtLiteral(t.text)) { zeile += quoten(t.text); continue; }
      const bytes = Buffer.from(t.text, 'utf8');
      this.#senden(Buffer.from(`${zeile}{${bytes.length}}\r\n`, 'latin1'));
      for (;;) {
        const a = await this.antwort();
        if (a.art === 'fort') break;
        if (a.art === 'tag' && a.tag === tag) return ende(a);
        if (a.art === 'un') ungetaggt.push(a);
      }
      this.#senden(bytes);
      zeile = '';
    }
    if (/[\r\n\0]/.test(zeile)) throw new Error('Gesperrt: Steuerzeichen im Befehl.');
    this.#senden(Buffer.from(`${zeile}\r\n`, 'latin1'));
    for (;;) {
      const a = await this.antwort();
      if (a.art === 'tag' && a.tag === tag) return ende(a);
      if (a.art === 'un') ungetaggt.push(a);
    }
  }
  schwaerzen(text) { return this.z.passwort ? String(text).split(this.z.passwort).join('***') : String(text); }
  async pflicht(...teile) {
    const r = await this.befehl(...teile);
    if (r.status !== 'OK') {
      const w = String(teile[0]).split(' ');
      throw new Error(`Der Server hat den Befehl ${w[0] === 'UID' ? `${w[0]} ${w[1]}` : w[0]} abgelehnt (${r.status}): ${this.schwaerzen(r.text) || 'ohne Begründung'}`);
    }
    return r;
  }
  async anmelden() {
    const gruss = await this.antwort();
    if (gruss.art !== 'un' || !/^\* (OK|PREAUTH)\b/i.test(gruss.text)) throw new Error(/^\* BYE\b/i.test(gruss.text ?? '') ? 'Der Server hat die Verbindung nicht angenommen.' : 'Unerwartete Antwort des Servers.');
    const f = await this.pflicht('CAPABILITY');
    const faehig = f.ungetaggt.map((a) => (typeof a.teile[0] === 'string' ? /^\* CAPABILITY (.*)$/i.exec(a.teile[0])?.[1] : null)).filter(Boolean).join(' ').toUpperCase().split(' ');
    if (faehig.includes('LOGINDISABLED')) throw new Error('Der Server erlaubt keine Anmeldung mit Passwort auf dieser Verbindung.');
    const r = await this.befehl('LOGIN ', wert(this.z.benutzer), ' ', wert(this.z.passwort));
    if (r.status === 'NO') throw new Error('Anmeldung abgelehnt. Stimmt das App-Passwort?');
    if (r.status !== 'OK') throw new Error('Anmeldung nicht möglich: Der Server hat den Befehl nicht verstanden.');
  }
  static async oeffnen(zugang, groessteMail) {
    const s = new Sitzung(zugang, groessteMail);
    try { await s.anmelden(); } catch (e) { s.zu(); throw e; }
    return s;
  }
  async schliessen() {
    if (!this.fehler && !this.socket.destroyed) { this.limit = Math.min(this.limit, LOGOUT_LIMIT_MS); try { await this.befehl('LOGOUT'); } catch { } }
    this.zu();
  }
}

async function mitSitzung(zugang, groessteMail, arbeit) {
  const s = await Sitzung.oeffnen(zugang, groessteMail);
  try { return await arbeit(s); } finally { await s.schliessen(); }
}

async function ordnerAuflisten(s) {
  const r = await s.pflicht('LIST "" "*"');
  const aus = [];
  for (const a of r.ungetaggt) {
    const t = zerlegen(a.teile);
    if (t[0] !== '*' || String(t[1]).toUpperCase() !== 'LIST' || !Array.isArray(t[2]) || t[4] === undefined) continue;
    const flags = t[2].map(String);
    if (flags.some((f) => /^\\(noselect|nonexistent)$/i.test(f))) continue;
    const roh = Buffer.isBuffer(t[4]) ? t[4].toString('utf8') : String(t[4]);
    aus.push({ name: utf7Dekodieren(roh), roh, flags });
  }
  return aus;
}
export async function ordnerListe(zugang) {
  return mitSitzung(zugang, undefined, ordnerAuflisten);
}
export async function verbindungPruefen(zugang) {
  return mitSitzung(zugang, undefined, async (s) => ({ ok: true, ordner: (await ordnerAuflisten(s)).map((o) => o.name) }));
}

const VERSUCHE_MAX = 5;
export async function mailsHolen(zugang, { ordner = ['INBOX'], stand = {}, seitTag = null, hoechstens = 200, groessteMail = 25e6 } = {}) {
  const seit = seitTag ? datumImap(seitTag) : null;
  return mitSitzung(zugang, groessteMail, async (s) => {
    const neuerStand = { ...stand }, mails = [], uebersprungen = [], mehr = [], zurueckgesetzt = [];
    for (const name of ordner) {
      const bei = await s.befehl('EXAMINE ', wert(utf7Kodieren(name)));
      if (bei.status !== 'OK') { uebersprungen.push({ ordner: name, uid: null, grund: `Ordner nicht lesbar: ${s.schwaerzen(bei.text) || bei.status}`, endgueltig: false }); continue; }
      const kopfText = bei.ungetaggt.map((a) => (typeof a.teile[0] === 'string' ? a.teile[0] : '')).join('\n');
      const gueltigkeit = /\[UIDVALIDITY (\d+)\]/i.exec(kopfText)?.[1], naechste = /\[UIDNEXT (\d+)\]/i.exec(kopfText)?.[1];
      const uidValidity = gueltigkeit ? Number(gueltigkeit) : null;
      const alt = stand[name];
      const weiter = !!alt && Number.isInteger(alt.letzteUid) && alt.uidValidity != null && Number(alt.uidValidity) === uidValidity;
      if (alt && !weiter && alt.uidValidity != null && Number(alt.uidValidity) !== uidValidity) zurueckgesetzt.push(name);
      const suche = weiter ? await s.pflicht('UID SEARCH UID ', `${alt.letzteUid + 1}:*`) : await s.pflicht(seit ? `UID SEARCH SINCE ${seit}` : 'UID SEARCH ALL');
      const offenAlt = new Map(weiter && Array.isArray(alt.offen) ? alt.offen.filter((o) => Number.isInteger(o?.uid)).map((o) => [o.uid, Number(o.versuche) || 1]) : []), offenNeu = [];
      let uids = [...new Set([...suchtreffer(suche.ungetaggt).filter((u) => !weiter || u > alt.letzteUid), ...offenAlt.keys()])].sort((a, b) => a - b);
      let bis;
      if (weiter) {
        if (uids.length > hoechstens) { uids = uids.slice(0, hoechstens); mehr.push(name); bis = uids.at(-1); }
        else bis = Math.max(alt.letzteUid, uids.at(-1) ?? 0);
      } else {
        bis = Math.max(naechste ? Number(naechste) - 1 : 0, uids.at(-1) ?? 0);
        if (uids.length > hoechstens) uids = uids.slice(-hoechstens);
      }
      const groessen = new Map();
      for (let i = 0; i < uids.length; i += GRUPPE_GROESSEN) {
        const r = await s.pflicht('UID FETCH ', uids.slice(i, i + GRUPPE_GROESSEN).join(','), ' (UID RFC822.SIZE)');
        for (const a of fetchAntworten(r.ungetaggt)) if (a.groesse != null) groessen.set(a.uid, a.groesse);
      }
      const holen = [];
      for (const uid of uids) {
        const g = groessen.get(uid);
        if (g != null && g > groessteMail) uebersprungen.push({ ordner: name, uid, grund: `zu groß (${g} Bytes, erlaubt sind ${groessteMail})`, endgueltig: true });
        else holen.push(uid);
      }
      let paket = [], summe = 0;
      const abholen = async () => {
        if (!paket.length) return;
        const r = await s.pflicht('UID FETCH ', paket.join(','), ' (UID RFC822.SIZE INTERNALDATE BODY.PEEK[])');
        const da = new Map(fetchAntworten(r.ungetaggt).map((a) => [a.uid, a]));
        for (const uid of paket) {
          const a = da.get(uid);
          if (!a || !a.roh) {
            const versuche = (offenAlt.get(uid) ?? 0) + 1, grund = a ? 'Der Server hat keinen Inhalt geliefert.' : 'Der Server hat die Mail nicht geliefert (vielleicht inzwischen gelöscht).';
            if (versuche >= VERSUCHE_MAX) uebersprungen.push({ ordner: name, uid, grund: `${grund} Nach ${versuche} Versuchen aufgegeben.`, endgueltig: true });
            else { offenNeu.push({ uid, versuche }); uebersprungen.push({ ordner: name, uid, grund, endgueltig: false, versuche }); }
          } else mails.push({ ordner: name, uid, datum: a.datum, groesse: a.groesse ?? a.roh.length, roh: a.roh });
        }
        paket = []; summe = 0;
      };
      for (const uid of holen) {
        const g = groessen.get(uid) ?? 0;
        if (paket.length && (paket.length >= GRUPPE_MAILS || summe + g > PAKET_BYTES)) await abholen();
        paket.push(uid); summe += g;
      }
      await abholen();
      neuerStand[name] = { uidValidity, letzteUid: bis, ...(offenNeu.length ? { offen: offenNeu } : {}) };
    }
    mails.sort((a, b) => (a.ordner === b.ordner ? a.uid - b.uid : 0));
    return { stand: neuerStand, mails, uebersprungen, mehr, zurueckgesetzt };
  });
}

export function mailDateiname(mail, betreff) {
  const d = mail?.datum ? new Date(mail.datum) : null, z = (n) => String(n).padStart(2, '0');
  const stempel = d && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}${z(d.getMinutes())}` : '0000-00-00 0000';
  let b = String(betreff ?? '').replace(/[/:\\"*?<>|\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  b = Array.from(b).slice(0, 80).join('').replace(/^[.\s]+/, '').replace(/[.\s]+$/, '');
  return `${stempel} ${b || `Mail ${mail?.uid}`}.eml`;
}
