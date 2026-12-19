const TEILE_HOECHSTENS = 200, TIEFE_HOECHSTENS = 8;

function kopfLesen(kopfText) {
  const k = {};
  for (const z of kopfText.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const m = /^([!-9;-~]+):[ \t]*(.*)$/.exec(z);
    if (m && !(m[1].toLowerCase() in k)) k[m[1].toLowerCase()] = m[2].trim();
  }
  return k;
}
const utf8Wenn = (s) => { if (!/[\x80-\xff]/.test(s)) return s; const t = Buffer.from(s, 'latin1').toString('utf8'); return t.includes('�') ? s : t; };
const decoder = (cs) => { const n = String(cs ?? 'utf-8').trim().toLowerCase().replace(/^"|"$/g, ''); try { return new TextDecoder(n === 'latin1' || n === 'iso8859-1' ? 'iso-8859-1' : n || 'utf-8'); } catch { return new TextDecoder('utf-8'); } };
export function wortDekodieren(s) {
  return utf8Wenn(String(s ?? '')).replace(/(=\?[^?\s]+\?[QqBb]\?[^?\s]*\?=)\s+(?==\?)/g, '$1').replace(/=\?([^?\s]+)\?([QqBb])\?([^?\s]*)\?=/g, (_, cs, art, t) => {
    try {
      const b = /b/i.test(art) ? Buffer.from(t, 'base64') : Buffer.from(t.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
      return decoder(cs.split('*')[0]).decode(b);
    } catch { return t; }
  });
}
export function parameter(roh) {
  const teile = [], s = String(roh ?? ''); let akt = '', in_ = false;
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === '"' && s[i - 1] !== '\\') in_ = !in_; if (c === ';' && !in_) { teile.push(akt); akt = ''; } else akt += c; }
  teile.push(akt);
  const wert = teile.shift().trim().toLowerCase(), roh2 = {};
  for (const t of teile) { const m = /^\s*([^=\s]+)\s*=\s*(.*?)\s*$/.exec(t); if (m) roh2[m[1].toLowerCase()] = m[2].replace(/^"(.*)"$/s, '$1').replace(/\\(.)/g, '$1'); }
  const p = {}, stuecke = {};
  for (const [k, v] of Object.entries(roh2)) {
    const m = /^([^*]+)\*(\d+)?(\*)?$/.exec(k);
    if (!m) { p[k] = wortDekodieren(v); continue; }
    (stuecke[m[1]] ??= []).push({ n: Number(m[2] ?? 0), v, kodiert: !!m[3] || (m[2] === undefined && k.endsWith('*')) });
  }
  for (const [k, l] of Object.entries(stuecke)) {
    l.sort((a, b) => a.n - b.n);
    let cs = 'utf-8';
    const bytes = l.map((x, i) => {
      let v = x.v;
      if (x.kodiert && i === 0) { const m = /^([^']*)'[^']*'(.*)$/s.exec(v); if (m) { cs = m[1] || cs; v = m[2]; } }
      return x.kodiert ? Buffer.from(v.replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1') : Buffer.from(v, 'latin1');
    });
    p[k] = decoder(cs).decode(Buffer.concat(bytes));
  }
  return { wert, p };
}

function qpDekodieren(s) { return Buffer.from(s.replace(/[ \t]+(\r?\n)/g, '$1').replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1'); }
function inhaltDekodieren(koerperLatin1, cte) {
  const c = String(cte ?? '').toLowerCase().trim();
  if (c === 'base64') return Buffer.from(koerperLatin1.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  if (c === 'quoted-printable') return qpDekodieren(koerperLatin1);
  return Buffer.from(koerperLatin1, 'latin1');
}
const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", euro: '€', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', copy: '©', reg: '®', ndash: '–', mdash: '—', bdquo: '„', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', hellip: '…', middot: '·', sect: '§', deg: '°', shy: '' };
export function htmlZuText(html) {
  return String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, '').replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h[1-6]|table|section|article|blockquote)\s*>/gi, '\n').replace(/<(p|div|tr|li|h[1-6]|table)\b[^>]*>/gi, '\n')
    .replace(/<\/t[dh]\s*>/gi, '   ').replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? (() => { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return ''; } })() : ENT[e] ?? ENT[e.toLowerCase()] ?? m))
    .replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function teilLesen(latin1, aus, tiefe) {
  if (aus.teile++ > TEILE_HOECHSTENS || tiefe > TIEFE_HOECHSTENS) return;
  const leer = /^\r?\n/.exec(latin1), ende = leer ? 0 : latin1.search(/\r?\n\r?\n/);
  const kopfText = leer ? '' : ende < 0 ? latin1 : latin1.slice(0, ende), koerper = leer ? latin1.slice(leer[0].length) : ende < 0 ? '' : latin1.slice(ende).replace(/^\r?\n\r?\n/, '');
  const k = kopfLesen(kopfText), ct = parameter(k['content-type'] || 'text/plain'), cd = parameter(k['content-disposition'] || ''), typ = ct.wert || 'text/plain';
  if (typ.startsWith('multipart/')) {
    const grenze = ct.p.boundary; if (!grenze) return;
    const marke = `--${grenze}`, stuecke = [];
    let pos = koerper.indexOf(marke);
    while (pos >= 0) {
      const start = koerper.indexOf('\n', pos); if (start < 0) break;
      if (koerper.startsWith(`${marke}--`, pos)) break;
      const naechste = koerper.indexOf(`\n${marke}`, start);
      const stueck = koerper.slice(start + 1, naechste < 0 ? koerper.length : naechste).replace(/\r$/, '');
      stuecke.push(stueck); if (naechste < 0) break; pos = naechste + 1;
    }
    if (typ === 'multipart/alternative') {
      const a = stuecke.map((s) => { const u = { text: '', html: '', anhaenge: [], teile: aus.teile }; teilLesen(s, u, tiefe + 1); aus.teile = u.teile; return u; });
      const t = a.find((u) => u.text.trim()), h = a.find((u) => u.html.trim());
      if (t && !aus.text) aus.text = t.text; if (h && !aus.html) aus.html = h.html;
      for (const u of a) aus.anhaenge.push(...u.anhaenge);
      return;
    }
    for (const s of stuecke) teilLesen(s, aus, tiefe + 1);
    return;
  }
  const daten = inhaltDekodieren(koerper, k['content-transfer-encoding']);
  const name = cd.p.filename || ct.p.name || null, anhang = cd.wert === 'attachment' || (!!name && !typ.startsWith('text/'));
  if (typ === 'message/rfc822' && !anhang) { teilLesen(daten.toString('latin1'), aus, tiefe + 1); return; }
  if (!anhang && typ === 'text/plain') { const t = decoder(ct.p.charset).decode(daten); aus.text = aus.text ? `${aus.text}\n\n${t}` : t; return; }
  if (!anhang && typ === 'text/html') { const t = decoder(ct.p.charset).decode(daten); aus.html = aus.html ? `${aus.html}\n${t}` : t; return; }
  if (daten.length) aus.anhaenge.push({ name: name ?? `Anhang ${aus.anhaenge.length + 1}`, typ, daten });
}

export function mailZerlegen(roh) {
  const latin1 = Buffer.isBuffer(roh) ? roh.toString('latin1') : Buffer.from(String(roh ?? ''), 'utf8').toString('latin1');
  const ende = latin1.search(/\r?\n\r?\n/), k = kopfLesen(ende < 0 ? latin1 : latin1.slice(0, ende));
  const aus = { text: '', html: '', anhaenge: [], teile: 0 };
  teilLesen(latin1, aus, 0);
  const von = wortDekodieren(k.from ?? ''), adresse = /<([^>]+)>/.exec(von)?.[1]?.trim() ?? (/[^\s<>"]+@[^\s<>"]+/.exec(von)?.[0] ?? ''), name = /^\s*"?([^"<]+?)"?\s*</.exec(von)?.[1]?.trim() || null;
  const d = k.date ? new Date(k.date.replace(/\s*\([^)]*\)\s*$/, '')) : null;
  const text = (aus.text || htmlZuText(aus.html)).replace(/\r\n/g, '\n').trim();
  return { betreff: wortDekodieren(k.subject ?? '').trim() || null, vonName: name, vonAdresse: adresse || null, an: wortDekodieren(k.to ?? '').trim() || null,
    datum: d && !isNaN(d) ? d : null, text, html: aus.html || null, anhaenge: aus.anhaenge };
}
