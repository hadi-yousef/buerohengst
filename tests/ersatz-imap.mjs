import net from 'node:net';

export const BENUTZER = 'mustermann@example.test', PASSWORT = 'geheim-123';
const MONATE = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const mail = (uid, datum, text) => ({ uid, datum, roh: Buffer.from(typeof text === 'string' ? text : text ?? `From: a@example.test\r\nSubject: Mail ${uid}\r\n\r\nText ${uid}\r\n`, 'latin1') });
export const warteBis = async (f, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('wartete vergeblich'); await new Promise((r) => setTimeout(r, 10)); } };

export const imapDatum = (tageZurueck, zeit, tz) => {
  const d = new Date(Date.now() - tageZurueck * 86400e3);
  return `${String(d.getUTCDate()).padStart(2, '0')}-${MONATE[d.getUTCMonth()]}-${d.getUTCFullYear()} ${zeit} ${tz}`;
};

export async function ersatz(opt = {}) {
  const o = {
    benutzer: BENUTZER, passwort: PASSWORT, haeppchen: false, umgekehrt: false, stumm: null, listeNO: null, validity: 111,
    ordner: { INBOX: { uidNext: 8, mails: [mail(5, '01-Oct-2026 10:00:00 +0200'), mail(6, '10-Nov-2026 08:30:00 +0100'), mail(7, '12-Nov-2026 18:45:10 -0500')] } },
    liste: ['* LIST (\\HasNoChildren) "/" "INBOX"'], ...opt,
  };
  const mitschrift = [], logins = [], sockets = new Set();
  const server = net.createServer((sock) => {
    sockets.add(sock); sock.setNoDelay(true);
    sock.on('close', () => sockets.delete(sock)); sock.on('error', () => {});
    if (o.stumm === 'gruss') return;
    let puf = Buffer.alloc(0), teil = null, gewaehlt = null;
    const senden = async (...teile) => {
      const b = Buffer.concat(teile.map((t) => (Buffer.isBuffer(t) ? t : Buffer.from(t, 'latin1'))));
      if (!o.haeppchen) { sock.write(b); return; }
      for (let i = 0; i < b.length; i++) { sock.write(b.subarray(i, i + 1)); await new Promise((r) => setImmediate(r)); }
    };
    senden('* OK [CAPABILITY IMAP4rev1] Ersatz-Server bereit\r\n');
    const befehl = async ({ text, lits }) => {
      const tag = text.split(' ')[0], rest = text.slice(tag.length + 1), verb = rest.split(' ')[0].toUpperCase();
      mitschrift.push(rest.replace(/\u0001(\d+)/g, '{lit$1}'));
      const werte = [...rest.matchAll(/"((?:[^"\\]|\\.)*)"|\u0001(\d+)/g)].map((m) => (m[2] !== undefined ? lits[+m[2]].toString('utf8') : m[1].replace(/\\(.)/g, '$1')));
      if (verb === 'CAPABILITY') return senden('* CAPABILITY IMAP4rev1\r\n', `${tag} OK fertig\r\n`);
      if (verb === 'LOGIN') {
        logins.push({ benutzer: werte[0], passwort: werte[1] });
        if (o.stumm === 'login') return;
        return werte[0] === o.benutzer && werte[1] === o.passwort ? senden(`${tag} OK angemeldet\r\n`) : senden(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)\r\n`);
      }
      if (verb === 'LIST') return o.listeNO ? senden(`${tag} NO ${o.listeNO}\r\n`) : senden(...o.liste.map((z) => `${z}\r\n`), `${tag} OK fertig\r\n`);
      if (verb === 'NOOP') return senden(`${tag} OK\r\n`);
      if (verb === 'LOGOUT') { await senden('* BYE tschüss\r\n', `${tag} OK abgemeldet\r\n`); return sock.end(); }
      if (verb === 'EXAMINE') {
        const roh = werte[0], f = o.ordner[roh];
        if (!f) return senden(`${tag} NO Ordner gibt es nicht\r\n`);
        gewaehlt = f;
        return senden(`* ${f.mails.length} EXISTS\r\n* OK [UIDVALIDITY ${f.validity ?? o.validity}] ok\r\n* OK [UIDNEXT ${f.uidNext}] ok\r\n${tag} OK [READ-ONLY] fertig\r\n`);
      }
      if (verb === 'UID' && gewaehlt) {
        const art = rest.split(' ')[1].toUpperCase(), alle = gewaehlt.mails;
        if (art === 'SEARCH') {
          let treffer = alle.map((m) => m.uid);
          const bereich = /^UID SEARCH UID (\d+):\*$/.exec(rest), seit = /^UID SEARCH SINCE (\d+)-(\w{3})-(\d{4})$/.exec(rest);
          if (bereich) {
            const max = Math.max(0, ...treffer), a = Math.min(+bereich[1], max), b = Math.max(+bereich[1], max);
            treffer = treffer.filter((u) => u >= a && u <= b);
          } else if (seit) {
            const grenze = Date.UTC(+seit[3], MONATE.indexOf(seit[2]), +seit[1]);
            treffer = alle.filter((m) => { const d = /^(\d+)-(\w{3})-(\d{4})/.exec(m.datum); return Date.UTC(+d[3], MONATE.indexOf(d[2]), +d[1]) >= grenze; }).map((m) => m.uid);
          } else if (rest !== 'UID SEARCH ALL') return senden(`${tag} BAD Suche unbekannt\r\n`);
          return senden(`* SEARCH${treffer.map((u) => ` ${u}`).join('')}\r\n${tag} OK fertig\r\n`);
        }
        if (art === 'FETCH') {
          const m = /^UID FETCH ([\d,]+) \((.*)\)$/.exec(rest);
          if (!m) return senden(`${tag} BAD Abruf unbekannt\r\n`);
          const teile = [];
          for (const uid of m[1].split(',').map(Number)) {
            const x = alle.find((y) => y.uid === uid); if (!x) continue;
            const stuecke = [];
            for (const a of m[2].split(' ')) {
              if (a === 'UID') stuecke.push(Buffer.from(`UID ${uid}`));
              else if (a === 'RFC822.SIZE') stuecke.push(Buffer.from(`RFC822.SIZE ${x.groesse ?? x.roh.length}`));
              else if (a === 'INTERNALDATE') stuecke.push(Buffer.from(`INTERNALDATE "${x.datum}"`));
              else if (a === 'BODY.PEEK[]') { if (!x.ohneInhalt) stuecke.push(Buffer.concat([Buffer.from(`BODY[] {${x.roh.length}}\r\n`), x.roh])); }
            }
            if (o.umgekehrt) stuecke.reverse();
            teile.push(Buffer.from(`* ${alle.indexOf(x) + 1} FETCH (`), Buffer.concat(stuecke.flatMap((st, i) => (i ? [Buffer.from(' '), st] : [st]))), Buffer.from(')\r\n'));
          }
          return senden(...teile, `${tag} OK fertig\r\n`);
        }
      }
      return senden(`${tag} BAD Befehl unbekannt\r\n`);
    };
    const lauf = () => {
      for (;;) {
        if (teil?.warte != null) {
          if (puf.length < teil.warte) return;
          teil.lits.push(puf.subarray(0, teil.warte)); teil.text += `\u0001${teil.lits.length - 1}`; puf = puf.subarray(teil.warte); teil.warte = null; continue;
        }
        const i = puf.indexOf('\r\n'); if (i < 0) return;
        const zeile = puf.subarray(0, i).toString('latin1'); puf = puf.subarray(i + 2);
        teil ??= { text: '', lits: [], warte: null };
        const m = /\{(\d+)\}$/.exec(zeile);
        if (m) { teil.text += zeile.slice(0, m.index); teil.warte = +m[1]; sock.write('+ bereit\r\n'); continue; }
        teil.text += zeile; const fertig = teil; teil = null; befehl(fertig);
      }
    };
    sock.on('data', (d) => { puf = Buffer.concat([puf, d]); lauf(); });
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return {
    port: server.address().port, mitschrift, logins, offen: () => sockets.size,
    zugang: (extra = {}) => ({ host: '127.0.0.1', port: server.address().port, tls: false, benutzer: BENUTZER, passwort: PASSWORT, zeitlimitMs: 5000, ...extra }),
    ende: async () => { for (const s of sockets) s.destroy(); await new Promise((ok) => server.close(ok)); },
  };
}
