export class Ende extends Error {}
const still = (e) => e instanceof Ende || e?.code === 'EPIPE';
process.on('uncaughtException', (e) => { if (still(e)) return; console.error(e); process.exitCode ||= 1; });
process.on('unhandledRejection', (e) => { if (still(e)) return; console.error(e); process.exitCode ||= 1; });
export function ende(code = 0) { process.exitCode = code; throw new Ende(`ende(${code})`); }
