import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function alsBefehl(metaUrl) { try { return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(metaUrl)); } catch { return false; } }
