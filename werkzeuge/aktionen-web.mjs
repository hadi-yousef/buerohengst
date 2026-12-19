import { appendFileSync } from 'node:fs';
import { createHmac, randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { aktionen, passt } from './aktionen.mjs';
import { agentWegErlauben } from './fenster.mjs';

const AGENT_KOPF = 'x-engine-agent', AKTION_KOPF = 'x-engine-aktion';

export function aktionenWeb({ wurzel, engine, dienst, kopf, intern = () => '', port = () => 0 }) {
  const V = aktionen(wurzel, { engine }), PROTOKOLL = process.env.ENGINE_WEGE_PROTOKOLL || '';
  let geheim = randomBytes(32).toString('hex'), strom = null, aus = false;
  const pfadVon = (req) => String(req.url ?? '').split('?')[0];

  function erlaubt(req) {
    const s = req.headers[AGENT_KOPF]; if (typeof s !== 'string' || s !== geheim) return false;
    const x = V.alle.find((w) => w.name === req.headers[AKTION_KOPF]); return !!x?.muster && passt(x.muster, req.method, pfadVon(req));
  }
  agentWegErlauben(erlaubt);
  function protokoll(req, res, schreibt = !['GET', 'HEAD'].includes(req.method)) {
    const pfad = pfadVon(req);
    if (!PROTOKOLL || !schreibt || !pfad.startsWith('/api/')) return;
    res.on('finish', () => { if (![403, 404, 405].includes(res.statusCode) && !V.wegVon(req.method, pfad)) try { appendFileSync(PROTOKOLL, `${req.method} ${pfad}\n`); } catch { } });
  }
  function hoeren() {
    if (aus || !dienst) return;
    const r = request({ socketPath: dienst, path: '/dienst/wege', agent: false, headers: { [kopf]: intern() } }, (a) => {
      if (a.statusCode !== 200) { a.resume(); return void setTimeout(hoeren, 1000).unref(); }
      let rest = ''; a.setEncoding('utf8');
      a.on('data', (d) => { rest += d; let i; while ((i = rest.indexOf('\n\n')) >= 0) { const z = rest.slice(0, i); rest = rest.slice(i + 2); if (z.startsWith('data: ')) try { ausfuehren(JSON.parse(z.slice(6))); } catch { } } });
      a.on('end', () => { strom = null; setTimeout(hoeren, 300).unref(); });
    });
    r.on('error', () => { strom = null; setTimeout(hoeren, 500).unref(); });
    r.end(); strom = r;
  }
  function selbst(m, versuch = 0) {
    return new Promise((ok) => {
      const k = m.koerper == null ? null : Buffer.from(String(m.koerper)), p = port();
      const r = request({ host: '127.0.0.1', port: p, path: m.pfad, method: m.methode, agent: false,
        headers: { Host: `127.0.0.1:${p}`, 'Content-Type': 'application/json', [AGENT_KOPF]: geheim, [AKTION_KOPF]: String(m.name ?? ''), ...(k ? { 'Content-Length': k.length } : {}) } }, (a) => {
        let t = ''; a.setEncoding('utf8'); a.on('data', (d) => { if (t.length < 4e6) t += d; });
        a.on('end', () => {
          if (a.statusCode === 307 && versuch < 3) return ok(selbst(m, versuch + 1));
          let antwort = t; try { antwort = JSON.parse(t); } catch { antwort = t.slice(0, 4000); }
          ok({ status: a.statusCode, antwort });
        });
      });
      r.on('error', (e) => ok({ status: 0, antwort: { fehler: e.message } }));
      r.end(k ?? undefined);
    });
  }
  async function ausfuehren(m) {
    if (m?.typ !== 'weg' || typeof m.pfad !== 'string' || !m.pfad.startsWith('/api/')) return;
    const e = await selbst(m), k = Buffer.from(JSON.stringify({ nr: m.nr, ...e }));
    const r = request({ socketPath: dienst, path: '/dienst/wege/ergebnis', method: 'POST', agent: false, headers: { 'Content-Type': 'application/json', 'Content-Length': k.length, [kopf]: intern() } }, (a) => a.resume());
    r.on('error', () => {}); r.end(k);
  }
  return {
    verzeichnis: V, erlaubt, protokoll,
    starten() { const i = intern(); if (i) geheim = createHmac('sha256', i).update('aktion-weg').digest('hex'); hoeren(); },
    aufhoeren() { aus = true; strom?.destroy(); },
  };
}
