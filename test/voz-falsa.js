// Imita src/voz.py: responde por linhas JSON, fora de ordem, e morre quando pedem.
import { createInterface } from 'node:readline';
for await (const l of createInterface({ input: process.stdin })) {
  const { id, op, texto, audio } = JSON.parse(l);
  if (texto === 'MORRA') process.exit(1);
  const r = op === 'falar' ? { audio: Buffer.from(`wav:${texto}`).toString('base64') }
    : op === 'ouvir' ? (audio === Buffer.from('ruim').toString('base64') ? { erro: 'áudio inválido' } : { texto: 'ciao' }) : { ok: true };
  setTimeout(() => console.log(JSON.stringify({ id, ...r })), texto === 'lenta' ? 80 : 0);
}
