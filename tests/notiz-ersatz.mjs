import { appendFileSync, existsSync } from 'node:fs';
const [nr, text] = process.argv.slice(2);
if (process.env.NOTIZ_ERSATZ_LOG) appendFileSync(process.env.NOTIZ_ERSATZ_LOG, JSON.stringify({ nr, text }) + '\n');
if (process.env.NOTIZ_ERSATZ_FEHLER && existsSync(process.env.NOTIZ_ERSATZ_FEHLER)) { console.error('Notiz-Dienst nicht erreichbar (Prüfung)'); process.exit(1); }
console.log('ok');
