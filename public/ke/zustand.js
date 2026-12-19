export const WIN = /Windows/i.test(navigator.userAgent);
export const dateiManager = WIN ? 'Explorer' : 'Finder';
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export { toast } from '../gemeinsam.js';
export const felder = {};
export const senden = (typ, wert) => document.dispatchEvent(new CustomEvent(`ke-${typ}`, { detail: wert }));
