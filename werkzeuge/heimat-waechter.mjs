import { join } from 'node:path';
import { heimatPruefen } from './heimat.mjs';

heimatPruefen(join(import.meta.dirname, '..'), { waechter: true });
