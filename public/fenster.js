(() => {
  if (window.__engineFensterDa) return; window.__engineFensterDa = true;
  const KOPF = 'X-Engine-Fenster', ORT = 'engine-fenster';
  let schluessel = '';
  try { if (typeof window.__engineFenster === 'string') schluessel = window.__engineFenster; delete window.__engineFenster; } catch { }
  const ausHuelle = !!schluessel;
  if (!schluessel) try { schluessel = sessionStorage.getItem(ORT) || ''; } catch { }
  const echt = window.fetch.bind(window);
  const eigen = (u) => { try { return new URL(u, location.href).origin === location.origin; } catch { return false; } };

  let abgelehnt = false, laeuft = null;
  const selbstGetan = () => (navigator.userActivation ? navigator.userActivation.isActive : true);
  function koppeln() {
    if (abgelehnt || ausHuelle) return Promise.resolve(false);
    laeuft ??= (async () => {
      try {
        const code = window.prompt('Dieses Browser-Fenster ist noch nicht freigeschaltet.\n\nCode eingeben. Er steht im Terminal der Engine; in der App unter Ansicht › Code für den Browser.\n\nAbbrechen: Das Fenster bleibt zum Ansehen (neu laden fragt wieder).');
        if (code === null || !String(code).trim()) { abgelehnt = true; return false; }
        const r = await echt('/api/app/fenster/koppeln', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.schluessel) { window.alert(d.fehler || 'Der Code stimmt nicht.'); return false; }
        schluessel = d.schluessel; try { sessionStorage.setItem(ORT, schluessel); } catch { }
        return true;
      } catch { return false; } finally { laeuft = null; }
    })();
    return laeuft;
  }

  window.fetch = async (ein, opt) => {
    const anfrage = typeof Request !== 'undefined' && ein instanceof Request ? ein : null;
    const methode = String(opt?.method ?? anfrage?.method ?? 'GET').toUpperCase();
    if (methode === 'GET' || methode === 'HEAD' || !eigen(anfrage ? anfrage.url : String(ein))) return echt(ein, opt);
    const senden = () => {
      const kopf = new Headers(opt?.headers ?? anfrage?.headers ?? {});
      if (schluessel) kopf.set(KOPF, schluessel);
      return echt(anfrage ? anfrage.clone() : ein, { ...opt, headers: kopf });
    };
    let r = await senden();
    if (r.status === 403 && r.headers.get(KOPF) === 'fehlt' && !opt?.keepalive && document.visibilityState !== 'hidden' && (laeuft || selbstGetan()) && await koppeln()) r = await senden();
    return r;
  };
})();
