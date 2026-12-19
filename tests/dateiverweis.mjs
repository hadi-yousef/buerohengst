import assert from 'node:assert/strict';
import { realpathSync, symlinkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export function dateiverweis(ordner, alias, ziel) {
  let pfad = alias;
  if (process.platform === 'win32') {
    symlinkSync(dirname(ziel), join(ordner, alias), 'junction');
    pfad += '/' + basename(ziel);
  } else {
    symlinkSync(ziel, join(ordner, alias));
  }
  assert.equal(realpathSync.native(join(ordner, pfad)), realpathSync.native(ziel));
  return pfad;
}
