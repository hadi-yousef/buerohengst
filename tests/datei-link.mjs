import { symlinkSync } from 'node:fs';
export function dateiLink(t, ziel, pfad) {
  try { symlinkSync(ziel, pfad); return true; }
  catch (e) {
    if (process.platform !== 'win32' || e.code !== 'EPERM') throw e;
    t.test('Dateiverknüpfung', { skip: 'Windows: symbolische Verknüpfungen nur mit Entwicklermodus' }, () => {});
    return false;
  }
}
