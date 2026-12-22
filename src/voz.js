// Voz do próprio computador, para navegadores sem voz italiana ou sem ditado (o Chromium não tem nenhum dos dois).
// O processo Python (voz.py) só existe enquanto é usado; o `uv` instala o que ele precisa na 1ª vez.
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CMD = process.env.VOZ_CMD?.split(' ') ?? [process.env.UV_BIN || 'uv', 'run', '--quiet', '--script', join(HERE, 'voz.py')];
const IDLE_MS = 10 * 60_000;     // os modelos ocupam ~1 GB: sem uso, o processo sai
const TIMEOUT_MS = 10 * 60_000;  // a 1ª vez inclui o download

export const disponivel = process.env.VOZ !== 'off' && (!!process.env.VOZ_CMD || spawnSync(CMD[0], ['--version']).status === 0);

let proc = null;
let idle;
let seq = 0;
const waiting = new Map(); // id → { resolve, reject, timer }

function start() {
  const p = spawn(CMD[0], CMD.slice(1), {
    stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, VOZ_DIR: process.env.VOZ_DIR || join(HERE, '..', 'data', 'voz') },
  });
  let rest = '';
  let log = '';
  p.stdout.setEncoding('utf8').on('data', (d) => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    for (const l of lines) {
      const { id, erro, ...r } = JSON.parse(l);
      const w = waiting.get(id);
      if (!w) continue;
      settle(id);
      if (erro) w.reject(new Error(`voz: ${erro}`)); else w.resolve(r);
    }
  });
  p.stderr.setEncoding('utf8').on('data', (d) => { log = (log + d).slice(-2000); });
  p.stdin.on('error', () => {});
  const gone = (why) => {
    if (proc === p) proc = null;
    for (const [id, w] of waiting) if (w.proc === p) { settle(id); w.reject(new Error(`a voz do computador parou: ${why}`)); }
  };
  p.on('error', (e) => gone(e.message));
  p.on('close', () => gone(log.trim().split('\n').pop() || 'sem detalhes'));
  return p;
}
function settle(id) {
  clearTimeout(waiting.get(id).timer);
  waiting.delete(id);
  clearTimeout(idle);
  idle = setTimeout(() => { if (!waiting.size) { proc?.stdin.end(); proc = null; } }, IDLE_MS).unref();
}

function ask(msg) {
  proc ??= start();
  const p = proc;
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error('a voz do computador demorou demais')); }, TIMEOUT_MS);
    waiting.set(id, { resolve, reject, timer, proc: p });
    p.stdin.write(`${JSON.stringify({ id, ...msg })}\n`);
  });
}

/** Áudio WAV do texto. velocidade: 1 = normal. */
export const falar = async (texto, velocidade) => Buffer.from((await ask({ op: 'falar', texto, velocidade })).audio, 'base64');
/** Texto em italiano do áudio gravado pelo navegador (webm, mp4, ogg ou wav). */
export const ouvir = async (audio) => (await ask({ op: 'ouvir', audio: audio.toString('base64') })).texto;
/** Carrega (e baixa, na 1ª vez) os modelos: o_que = ['falar', 'ouvir']. */
export const preparar = (o_que) => ask({ op: 'preparar', o_que });

if (process.argv[1] === fileURLToPath(import.meta.url)) { // npm run voz
  if (!disponivel) { console.error('\n  Falta o `uv`: https://docs.astral.sh/uv/getting-started/installation/\n'); process.exit(1); }
  console.log('\n  Preparando a voz (na 1ª vez baixa os modelos)…');
  await preparar(['falar', 'ouvir']);
  console.log(`  ✓ Voz e ditado prontos. Teste: “${await ouvir(await falar('Buongiorno, come stai?', 1))}”\n`);
  process.exit(0);
}
