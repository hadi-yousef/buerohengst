import { sym } from './symbole.js';
import { esc } from './gemeinsam.js';

let schliessen = null;
export const menueZu = () => schliessen?.();
export function menueAuf(x, y, eintraege, beimSchliessen) {
  schliessen?.();
  const grund = document.createElement('div'), m = document.createElement('div');
  grund.className = 'km-grund';
  m.className = 'km'; m.tabIndex = -1; m.setAttribute('role', 'menu');
  m.innerHTML = eintraege.map((e, i) => (e === '-' ? '<hr>' : `<button type="button" role="menuitem" tabindex="-1" data-i="${i}" class="${e.rot ? 'rot' : ''}${e.aus ? ' aus' : ''}"${e.aus ? ' aria-disabled="true"' : ''}>${e.an === undefined ? sym(e.icon) : e.an ? sym('check') : '<svg class="i"></svg>'}${esc(e.text)}</button>`)).join('');
  document.body.append(grund, m);
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
  m.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
  m.focus();

  const FREI = 'button:not(.aus)';
  let aktiv = null;
  const markieren = (b) => { aktiv?.classList.remove('fokus'); aktiv = b ?? null; aktiv?.classList.add('fokus'); };
  const zu = () => {
    if (schliessen !== zu) return;
    schliessen = null; grund.remove(); m.remove();
    document.removeEventListener('keydown', taste, true); removeEventListener('resize', zu); removeEventListener('blur', zu);
    beimSchliessen?.();
  };
  function taste(e) {
    const k = [...m.querySelectorAll(FREI)], i = k.indexOf(aktiv);
    if (e.key === 'Escape') zu();
    else if (e.key === 'ArrowDown') markieren(k[i + 1] ?? k[0]);
    else if (e.key === 'ArrowUp') markieren(k[i - 1] ?? k.at(-1));
    else if (e.key === 'Enter' || e.key === ' ') aktiv?.click();
    e.preventDefault(); e.stopPropagation();
  }
  document.addEventListener('keydown', taste, true); addEventListener('resize', zu); addEventListener('blur', zu);
  grund.onmousedown = (e) => { if (e.button !== 2 && !e.ctrlKey) zu(); };
  grund.oncontextmenu = (e) => { e.preventDefault(); zu(); document.elementFromPoint(e.clientX, e.clientY)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: e.clientX, clientY: e.clientY })); };
  m.oncontextmenu = (e) => e.preventDefault();
  m.onmousemove = (e) => markieren(e.target.closest(FREI));
  m.onmouseleave = () => markieren(null);
  m.onclick = (e) => { const b = e.target.closest(FREI); if (!b) return; zu(); eintraege[+b.dataset.i].tun(); };
  schliessen = zu;
}
