export function bremse({ fenster = 10 * 60e3, frei = 3, basis = 1000, max = 60e3 } = {}) {
  const zeiten = [];
  const kuerzen = (jetzt) => { while (zeiten.length && jetzt - zeiten[0] > fenster) zeiten.shift(); };
  return {
    start(jetzt = Date.now()) { kuerzen(jetzt); zeiten.push(jetzt); const n = zeiten.length - frei; return n <= 0 ? 0 : Math.min(max, basis * 2 ** (n - 1)); },
    zahl(jetzt = Date.now()) { kuerzen(jetzt); return zeiten.length; },
    zuruecksetzen() { zeiten.length = 0; },
  };
}
