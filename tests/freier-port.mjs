import { createServer } from 'node:net';

export const freierPort = () => new Promise((ok, fehler) => {
  const s = createServer(); s.on('error', fehler);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});
