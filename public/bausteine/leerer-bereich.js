import { esc } from '../gemeinsam.js';
import { sym } from '../symbole.js';

export function leererBereich({ id, titel, symbol }) {
  return {
    id, titel, layout: { links: false, rechts: false },
    aktivieren(c) { c.mitte.innerHTML = `<div class="leerzustand vl-leer">${sym(symbol)}<b>${esc(titel)}</b><p>Inhalt kommt je nach Engine.</p></div>`; },
  };
}
