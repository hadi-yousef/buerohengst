import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANBIETER, befehlPruefen, mailDateiname, mailsHolen, ordnerListe, utf7Dekodieren, utf7Kodieren, verbindungPruefen } from '../werkzeuge/imap.mjs';
import { freierPort } from './freier-port.mjs';

import { BENUTZER, PASSWORT, ersatz, mail, warteBis } from './ersatz-imap.mjs';
const MONATE = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const mitServer = (opt, f) => async () => { const s = await ersatz(opt); try { await f(s); } finally { await s.ende(); } };

test('Anbieter: Gmail und iCloud-Mail mit Server und Hilfe-Adresse', () => {
  assert.equal(ANBIETER.gmail.host, 'imap.gmail.com'); assert.equal(ANBIETER.gmail.port, 993);
  assert.equal(ANBIETER.icloud.host, 'imap.mail.me.com'); assert.match(ANBIETER.gmail.hilfe, /^https:\/\//);
});

test('LOGIN: Passwort mit " und \\ wird richtig gequotet', mitServer({ passwort: 'pa"ss\\wort' }, async (s) => {
  const r = await verbindungPruefen(s.zugang({ passwort: 'pa"ss\\wort' }));
  assert.equal(r.ok, true); assert.deepEqual(r.ordner, ['INBOX']);
  assert.equal(s.mitschrift.find((z) => z.startsWith('LOGIN')), `LOGIN "${BENUTZER}" "pa\\"ss\\\\wort"`);
  assert.deepEqual(s.logins, [{ benutzer: BENUTZER, passwort: 'pa"ss\\wort' }]);
}));

test('LOGIN: Passwort mit Umlaut geht als Literal {n} (nach „+“)', mitServer({ passwort: 'pässwört' }, async (s) => {
  await verbindungPruefen(s.zugang({ passwort: 'pässwört' }));
  assert.equal(s.mitschrift.find((z) => z.startsWith('LOGIN')), `LOGIN "${BENUTZER}" {lit0}`);
  assert.equal(s.logins[0].passwort, 'pässwört', 'die Bytes sind UTF-8, der Server liest sie gleich zurück');
}));

test('NO auf LOGIN: „Anmeldung abgelehnt“, ohne das Passwort, Verbindung zu', mitServer({}, async (s) => {
  await assert.rejects(() => verbindungPruefen(s.zugang({ passwort: 'falsches-Passwort-42' })), (e) => {
    assert.match(e.message, /^Anmeldung abgelehnt\. Stimmt das App-Passwort\?$/);
    assert.ok(!e.message.includes('falsches-Passwort-42')); return true;
  });
  await warteBis(() => s.offen() === 0);
}));

test('Eine Ablehnung mit dem Passwort im Text wird geschwärzt', mitServer({ listeNO: `kaputt ${PASSWORT} kaputt` }, async (s) => {
  await assert.rejects(() => verbindungPruefen(s.zugang()), (e) => { assert.ok(!e.message.includes(PASSWORT), e.message); assert.match(e.message, /LIST abgelehnt \(NO\)/); return true; });
  await warteBis(() => s.offen() === 0);
}));

test('Zugang ohne Passwort: Fehler, ohne Verbindung', async () => {
  await assert.rejects(() => verbindungPruefen({ host: '127.0.0.1', benutzer: 'a' }), /Zugang unvollständig/);
});

test('Server nicht erreichbar (niemand hört am Port)', async () => {
  const port = await freierPort();
  await assert.rejects(() => verbindungPruefen({ host: '127.0.0.1', port, tls: false, benutzer: 'a', passwort: 'b', zeitlimitMs: 3000 }), /Server nicht erreichbar/);
});

test('Zeitüberschreitung ohne Gruß: Fehler, Socket zu, kein hängender Test', { timeout: 10000 }, mitServer({ stumm: 'gruss' }, async (s) => {
  const t = Date.now();
  await assert.rejects(() => verbindungPruefen(s.zugang({ zeitlimitMs: 250 })), /Zeitüberschreitung/);
  assert.ok(Date.now() - t < 5000);
  await warteBis(() => s.offen() === 0);
}));

test('Zeitüberschreitung nach dem Gruß (LOGIN bleibt unbeantwortet): Socket zu', { timeout: 10000 }, mitServer({ stumm: 'login' }, async (s) => {
  await assert.rejects(() => mailsHolen(s.zugang({ zeitlimitMs: 250 })), (e) => { assert.match(e.message, /Zeitüberschreitung/); assert.ok(!e.message.includes(PASSWORT)); return true; });
  await warteBis(() => s.offen() === 0);
}));

test('Ordnerliste: Namen dekodiert, roh bleibt, \\Noselect fehlt, Literal-Name geht', mitServer({
  liste: ['* LIST (\\HasNoChildren) "/" "INBOX"', '* LIST (\\Noselect \\HasChildren) "/" "[Gmail]"', '* LIST (\\HasNoChildren \\Drafts) "/" "[Gmail]/Entw&APw-rfe"',
    '* LIST (\\HasNoChildren) "/" "R&- &AOQ-"', '* LIST () "/" {5}\r\nSent2', '* LIST (\\NonExistent) "/" "Weg"'],
}, async (s) => {
  const l = await ordnerListe(s.zugang());
  assert.deepEqual(l.map((o) => o.name), ['INBOX', '[Gmail]/Entwürfe', 'R& ä', 'Sent2']);
  assert.deepEqual(l.map((o) => o.roh), ['INBOX', '[Gmail]/Entw&APw-rfe', 'R&- &AOQ-', 'Sent2']);
  assert.deepEqual(l[1].flags, ['\\HasNoChildren', '\\Drafts']);
}));

test('Ordnernamen: modified UTF-7 hin und zurück (Umlaute, &, Chinesisch, Emoji)', () => {
  assert.equal(utf7Kodieren('Entwürfe'), 'Entw&APw-rfe');
  assert.equal(utf7Dekodieren('Entw&APw-rfe'), 'Entwürfe');
  assert.equal(utf7Kodieren('&'), '&-'); assert.equal(utf7Dekodieren('&-'), '&');
  assert.equal(utf7Dekodieren('~peter/mail/&U,BTFw-/&ZeVnLIqe-'), '~peter/mail/台北/日本語', 'Beispiel aus RFC 3501, 5.1.3');
  assert.equal(utf7Kodieren('~peter/mail/台北/日本語'), '~peter/mail/&U,BTFw-/&ZeVnLIqe-');
  for (const n of ['INBOX', 'Rechnungen & Belege', 'Übung äöü ß', '中文/文件夹', 'a&-b', '&&', 'Mail 📬 neu', '[Gmail]/Alle E-Mails', 'x\r\ny', '"Zitat" \\ Name', '']) {
    assert.equal(utf7Dekodieren(utf7Kodieren(n)), n, n);
    assert.match(utf7Kodieren(n), /^[\x20-\x7e]*$/, 'kodiert ist nur noch ASCII');
  }
  assert.equal(utf7Dekodieren('Rest&nichtzu'), 'Rest&nichtzu', 'kaputte Folge bleibt stehen');
});

test('Sperre: nur lesende Befehle gehen durch, alles andere wirft', () => {
  for (const z of ['CAPABILITY', 'NOOP', 'LOGOUT', 'LOGIN "a" "b"', 'LIST "" "*"', 'EXAMINE "INBOX"', 'UID SEARCH ALL', 'UID SEARCH UID 6:*', 'UID SEARCH SINCE 11-Nov-2026',
    'UID FETCH 1,2,3 (UID RFC822.SIZE)', 'UID FETCH 1:5 (UID RFC822.SIZE INTERNALDATE BODY.PEEK[])', 'uid fetch 4 (BODY.PEEK[HEADER])']) assert.doesNotThrow(() => befehlPruefen(z), z);
  for (const z of ['STORE 1 +FLAGS (\\Seen)', 'UID STORE 1 +FLAGS (\\Seen)', 'COPY 1 "Archiv"', 'UID COPY 1 "Archiv"', 'UID MOVE 1 "Archiv"', 'MOVE 1 "Archiv"', 'EXPUNGE', 'UID EXPUNGE 1',
    'APPEND "INBOX" {10}', 'DELETE "Ordner"', 'SELECT "INBOX"', 'CREATE "x"', 'RENAME "a" "b"', 'SUBSCRIBE "a"', 'CLOSE', 'IDLE', 'STARTTLS', 'A001 EXAMINE "INBOX"',
    'UID FETCH 1 (BODY[])', 'UID FETCH 1 (RFC822)', 'UID FETCH 1 (UID BODY[TEXT])', 'UID FETCH 1 (UID) (BODY[])', 'UID FETCH 1 (UID BODY.PEEK[]) x',
    'UID', 'NOOP extra', 'EXAMINE "x"\r\nA2 STORE 1 +FLAGS (\\Seen)', 'LIST\n', '']) assert.throws(() => befehlPruefen(z), /Gesperrt/, JSON.stringify(z));
  assert.throws(() => befehlPruefen('STORE 1 +FLAGS (\\Seen)'), (e) => !e.message.includes('+FLAGS'), 'die Meldung nennt nur das Befehlswort');
});

test('Nur lesen: EXAMINE statt SELECT, BODY.PEEK statt BODY, nie ein schreibender Befehl (Mitschrift)', mitServer({}, async (s) => {
  const r = await mailsHolen(s.zugang(), { ordner: ['INBOX'] });
  assert.equal(r.mails.length, 3);
  const m = s.mitschrift;
  assert.ok(m.includes('EXAMINE "INBOX"')); assert.ok(!m.some((z) => /^SELECT/i.test(z)));
  const abruf = m.filter((z) => /FETCH.*RFC822\.SIZE INTERNALDATE/.test(z));
  assert.ok(abruf.length && abruf.every((z) => z.includes('BODY.PEEK[]') && !/BODY\[/.test(z)), 'Inhalt nur mit BODY.PEEK');
  assert.ok(m.every((z) => /^(CAPABILITY|LOGIN|LIST|EXAMINE|UID SEARCH|UID FETCH|NOOP|LOGOUT)\b/.test(z)), m.join(' | '));
  assert.ok(!m.some((z) => /STORE|COPY|MOVE|EXPUNGE|APPEND|DELETE|FLAGS \(/.test(z)));
  assert.equal(m.at(-1), 'LOGOUT', 'zum Schluss abgemeldet');
  await warteBis(() => s.offen() === 0);
}));

test('Ordnername mit Steuerzeichen und Anführungszeichen kann keinen zweiten Befehl einschleusen', mitServer({}, async (s) => {
  const r = await mailsHolen(s.zugang(), { ordner: ['x"\r\nA9 STORE 1 +FLAGS (\\Seen)\r\n'] });
  assert.equal(r.mails.length, 0); assert.equal(r.uebersprungen[0].uid, null); assert.match(r.uebersprungen[0].grund, /Ordner nicht lesbar/);
  assert.ok(s.mitschrift.every((z) => /^(CAPABILITY|LOGIN|LIST|EXAMINE|UID SEARCH|UID FETCH|LOGOUT)\b/.test(z)), s.mitschrift.join(' | '));
  assert.equal(s.mitschrift.filter((z) => /^EXAMINE/.test(z)).length, 1, 'ein EXAMINE, kein zweiter Befehl aus dem Namen');
}));

test('Datum und Größe: INTERNALDATE als ISO, RFC822.SIZE als Zahl', mitServer({}, async (s) => {
  const r = await mailsHolen(s.zugang());
  assert.deepEqual(r.mails.map((x) => x.datum), ['2026-10-01T08:00:00.000Z', '2026-11-10T07:30:00.000Z', '2026-11-12T23:45:10.000Z']);
  assert.deepEqual(r.mails.map((x) => x.groesse), r.mails.map((x) => x.roh.length));
  assert.deepEqual(r.stand, { INBOX: { uidValidity: 111, letzteUid: 7 } }, 'erstes Mal: Stand bis zur größten UID');
}));

test('Literale byte-genau: „)“, „* 3 FETCH“, CRLF und 8-Bit im Inhalt, Antwort in 1-Byte-Häppchen', { timeout: 20000 }, async () => {
  const gemein = Buffer.concat([
    Buffer.from('From: x@example.test\r\nSubject: Gr\xfc\xdfe\r\n\r\nZeile mit ) und ( und " dazu\r\n* 3 FETCH (UID 99 BODY[] {4}\r\nxxxx)\r\nA001 OK fertig\r\n+ bereit\r\n{7}\r\n', 'latin1'),
    Buffer.from([0x00, 0x80, 0xff, 0xfe, 0x0d, 0x0a, 0x0a, 0x0d]), Buffer.from('Ende )\r\n)\r\n', 'latin1'),
  ]);
  for (const opt of [{ haeppchen: true }, { haeppchen: false }, { haeppchen: true, umgekehrt: true }]) {
    const s = await ersatz({ ...opt, ordner: { INBOX: { uidNext: 4, mails: [{ uid: 3, datum: '11-Nov-2026 10:00:00 +0000', roh: gemein }, mail(4, '11-Nov-2026 11:00:00 +0000')] } } });
    try {
      const r = await mailsHolen(s.zugang());
      assert.equal(r.mails.length, 2, JSON.stringify(opt));
      assert.ok(Buffer.compare(r.mails[0].roh, gemein) === 0, `byte-gleich ${JSON.stringify(opt)}`);
      assert.equal(r.mails[0].uid, 3); assert.equal(r.mails[1].uid, 4);
      assert.equal(r.uebersprungen.length, 0);
    } finally { await s.ende(); }
  }
});

test('Neue UIDs: Stand letzteUid 5 → nur UID 6 und 7; ohne neue Mail meldet der Server UID 5 zurück → keine Mail', mitServer({}, async (s) => {
  const r = await mailsHolen(s.zugang(), { stand: { INBOX: { uidValidity: 111, letzteUid: 5 }, Anderer: { uidValidity: 1, letzteUid: 9 } } });
  assert.deepEqual(r.mails.map((m) => m.uid), [6, 7]);
  assert.ok(s.mitschrift.includes('UID SEARCH UID 6:*'));
  assert.deepEqual(r.stand, { INBOX: { uidValidity: 111, letzteUid: 7 }, Anderer: { uidValidity: 1, letzteUid: 9 } }, 'fremde Einträge bleiben');
  assert.deepEqual(r.zurueckgesetzt, []);
  const r2 = await mailsHolen(s.zugang(), { stand: r.stand });
  assert.ok(s.mitschrift.includes('UID SEARCH UID 8:*'));
  assert.deepEqual(r2.mails, []); assert.deepEqual(r2.uebersprungen, []);
  assert.deepEqual(r2.stand.INBOX, { uidValidity: 111, letzteUid: 7 });
  const abrufe = s.mitschrift.filter((z) => /BODY\.PEEK/.test(z));
  assert.equal(abrufe.length, 1, 'beim zweiten Mal wird nichts abgeholt');
}));

test('Viele neue Mails: beim Weiterlesen die ältesten zuerst, der Stand rückt nur bis dorthin, „mehr“ nennt den Ordner', mitServer({}, async (s) => {
  const r = await mailsHolen(s.zugang(), { stand: { INBOX: { uidValidity: 111, letzteUid: 4 } }, hoechstens: 2 });
  assert.deepEqual(r.mails.map((m) => m.uid), [5, 6]); assert.deepEqual(r.mehr, ['INBOX']); assert.equal(r.stand.INBOX.letzteUid, 6);
  const r2 = await mailsHolen(s.zugang(), { stand: r.stand, hoechstens: 2 });
  assert.deepEqual(r2.mails.map((m) => m.uid), [7]); assert.deepEqual(r2.mehr, []);
}));

test('Erstes Mal mit zu vielen Mails: die neuesten, der Stand geht bis zur größten UID', mitServer({}, async (s) => {
  const r = await mailsHolen(s.zugang(), { hoechstens: 2 });
  assert.deepEqual(r.mails.map((m) => m.uid), [6, 7]); assert.equal(r.stand.INBOX.letzteUid, 7);
}));

test('uidValidity geändert → neu suchen: mit seitTag SINCE (englische Monatskürzel), ohne ALL', mitServer({}, async (s) => {
  const alt = { INBOX: { uidValidity: 999, letzteUid: 5 } };
  const a = await mailsHolen(s.zugang(), { stand: alt, seitTag: '2026-11-01' });
  assert.ok(s.mitschrift.includes('UID SEARCH SINCE 1-Nov-2026'), s.mitschrift.join(' | '));
  assert.deepEqual(a.mails.map((m) => m.uid), [6, 7]); assert.deepEqual(a.zurueckgesetzt, ['INBOX']);
  assert.deepEqual(a.stand.INBOX, { uidValidity: 111, letzteUid: 7 });
  const b = await mailsHolen(s.zugang(), { stand: alt });
  assert.ok(s.mitschrift.includes('UID SEARCH ALL'));
  assert.deepEqual(b.mails.map((m) => m.uid), [5, 6, 7]);
  const c = await mailsHolen(s.zugang(), { seitTag: '2026-12-31' });
  assert.deepEqual(c.mails, []); assert.equal(c.stand.INBOX.letzteUid, 7);
  await assert.rejects(() => mailsHolen(s.zugang(), { seitTag: '1.11.2026' }), /JJJJ-MM-TT/);
}));

test('Große Mail wird übersprungen und nicht abgeholt', mitServer({
  ordner: { INBOX: { uidNext: 8, mails: [mail(5, '10-Nov-2026 10:00:00 +0000'), { ...mail(6, '10-Nov-2026 11:00:00 +0000', 'x'.repeat(500)) }, mail(7, '10-Nov-2026 12:00:00 +0000')] } },
}, async (s) => {
  const r = await mailsHolen(s.zugang(), { groessteMail: 300 });
  assert.deepEqual(r.mails.map((m) => m.uid), [5, 7]);
  assert.equal(r.uebersprungen.length, 1);
  assert.deepEqual({ ordner: r.uebersprungen[0].ordner, uid: r.uebersprungen[0].uid }, { ordner: 'INBOX', uid: 6 }); assert.match(r.uebersprungen[0].grund, /zu groß/);
  assert.equal(r.stand.INBOX.letzteUid, 7, 'die übersprungene zählt als erledigt');
  const abruf = s.mitschrift.filter((z) => /BODY\.PEEK/.test(z));
  assert.ok(abruf.length && abruf.every((z) => !/\b6\b/.test(z)), abruf.join(' | '));
}));

test('Mehrere Ordner (mit Umlaut im Namen) und ein fehlender Ordner; Abholung in Gruppen zu 20', mitServer({
  ordner: {
    INBOX: { uidNext: 3, validity: 5, mails: [mail(1, '10-Nov-2026 10:00:00 +0000'), mail(2, '10-Nov-2026 10:01:00 +0000')] },
    'Entw&APw-rfe': { uidNext: 46, validity: 6, mails: Array.from({ length: 45 }, (_, i) => mail(i + 1, '11-Nov-2026 09:00:00 +0000')) },
  },
}, async (s) => {
  const r = await mailsHolen(s.zugang(), { ordner: ['INBOX', 'Entwürfe', 'Gibt es nicht'] });
  assert.equal(r.mails.filter((m) => m.ordner === 'INBOX').length, 2); assert.equal(r.mails.filter((m) => m.ordner === 'Entwürfe').length, 45);
  assert.deepEqual(r.stand, { INBOX: { uidValidity: 5, letzteUid: 2 }, Entwürfe: { uidValidity: 6, letzteUid: 45 } });
  assert.equal(r.uebersprungen.length, 1); assert.equal(r.uebersprungen[0].ordner, 'Gibt es nicht');
  assert.ok(s.mitschrift.includes('EXAMINE "Entw&APw-rfe"'));
  const gr = s.mitschrift.filter((z) => /BODY\.PEEK/.test(z)).map((z) => /^UID FETCH ([\d,]+)/.exec(z)[1].split(',').length);
  assert.ok(gr.every((n) => n <= 20), `Gruppen: ${gr}`); assert.equal(gr.reduce((a, b) => a + b, 0), 47);
}));

test('Dateiname: Datum und Uhrzeit vorn, Betreff gesäubert und gekürzt', () => {
  const m = { uid: 9, datum: '2026-11-12T14:05:00.000Z' }, d = new Date(m.datum), z = (n) => String(n).padStart(2, '0');
  const vorn = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}${z(d.getMinutes())}`;
  assert.equal(mailDateiname(m, 'Rechnung Nr. 5'), `${vorn} Rechnung Nr. 5.eml`);
  const n = mailDateiname(m, 'Re: a/b\\c:d\r\ne\u0007f  g');
  assert.equal(n, `${vorn} Re a b c d e f g.eml`); assert.ok(!/[/\\:\u0000-\u001f]/.test(n.slice(vorn.length)));
  assert.equal(mailDateiname(m, '...versteckt'), `${vorn} versteckt.eml`);
  assert.equal(mailDateiname(m, 'ä'.repeat(100)), `${vorn} ${'ä'.repeat(80)}.eml`);
  assert.equal(mailDateiname(m, '📬'.repeat(100)), `${vorn} ${'📬'.repeat(80)}.eml`, 'gekürzt nach Zeichen, nie mitten in einem Zeichen');
  for (const leer of [undefined, null, '', '   ', '///', '...']) assert.equal(mailDateiname(m, leer), `${vorn} Mail 9.eml`);
  assert.equal(mailDateiname({ uid: 3 }, 'x'), '0000-00-00 0000 x.eml');
});
