// Servidor local: API JSON + arquivos da interface. Sem dependências além do Node.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './src/db.js';
import { chat, currentProvider, PROVIDERS } from './src/tutor.js';

const PORT = Number(process.env.PORT || 5050);
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json' };

const routes = [
  ['GET', '/api/stats', () => store.stats()],
  ['GET', '/api/state', () => store.tutorState()],
  ['GET', '/api/lesson', () => {
    const l = store.currentLesson();
    return { lesson: l, messages: l ? store.lessonMessages(l.id) : [] };
  }],
  ['POST', '/api/lesson/start', async (_, body) => {
    if (store.currentLesson()) return { lesson: store.currentLesson() };
    store.startLesson(body.topic);
    return await chat('[INICIAR AULA]');
  }],
  ['POST', '/api/lesson/end', () => store.endLesson()],
  ['POST', '/api/chat', async (_, body) => {
    if (!body.text?.trim()) throw Object.assign(new Error('mensagem vazia'), { status: 400 });
    return await chat(body.text.trim());
  }],
  ['GET', '/api/lessons', () => store.listLessons()],
  ['GET', /^\/api\/lessons\/(\d+)$/, ([id]) => ({ ...store.lessonSummary(+id), messages: store.lessonMessages(+id) })],
  ['GET', '/api/words', (_, __, q) => store.listWords({ q: q.get('q') || '', filter: q.get('filter') || 'all' })],
  ['POST', '/api/words', (_, b) => {
    if (b.counted) store.useWord(b);
    if (b.card || !b.counted) store.addCard(b);
    return { ok: true };
  }],
  ['PATCH', /^\/api\/words\/(\d+)$/, ([id], b) => store.updateWord(+id, b)],
  ['DELETE', /^\/api\/words\/(\d+)$/, ([id]) => { store.deleteWord(+id); return { ok: true }; }],
  ['GET', '/api/review', () => store.dueCards(50)],
  ['POST', '/api/review', (_, b) => store.reviewWord(b.it, !!b.ok)],
  ['GET', '/api/adjustments', () => store.listAdjustments()],
  ['POST', '/api/adjustments', (_, b) => { store.addAdjustment(b.text); return store.listAdjustments(); }],
  ['DELETE', /^\/api\/adjustments\/(\d+)$/, ([id]) => { store.removeAdjustment(id); return store.listAdjustments(); }],
  ['GET', '/api/settings', () => settings()],
  ['POST', '/api/settings', (_, b) => {
    if (b.provider && PROVIDERS.includes(b.provider)) store.setSetting('provider', b.provider);
    return settings();
  }],
  ['POST', '/api/import', (_, b) => store.importSalvar(b.text || '')],
];

function settings() {
  const key = process.env.OPENROUTER_API_KEY;
  return {
    provider: currentProvider(),
    providers: PROVIDERS,
    openrouter: { configured: !!key && key !== 'CHAVE_AQUI', model: process.env.OPENROUTER_MODEL || null },
    claude: { model: process.env.TUTOR_MODEL || 'padrão do Claude Code' },
  };
}

async function readBody(req) {
  let s = '';
  for await (const c of req) s += c;
  return s ? JSON.parse(s) : {};
}

const send = (res, status, data, type = 'application/json') => {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(data) : data);
};

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      for (const [method, path, fn] of routes) {
        if (method !== req.method) continue;
        const m = typeof path === 'string' ? (path === url.pathname ? [] : null) : url.pathname.match(path)?.slice(1);
        if (!m) continue;
        const body = ['POST', 'PATCH'].includes(req.method) ? await readBody(req) : {};
        return send(res, 200, await fn(m, body, url.searchParams));
      }
      return send(res, 404, { error: 'rota não encontrada' });
    }
    const file = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!file.startsWith(PUBLIC)) return send(res, 403, 'proibido', 'text/plain');
    const data = await readFile(file).catch(() => readFile(join(PUBLIC, 'index.html')));
    send(res, 200, data, TYPES[extname(file)] || 'text/html; charset=utf-8');
  } catch (e) {
    console.error(e);
    send(res, e.status || 500, { error: e.message });
  }
}).listen(PORT, HOST, () => {
  console.log(`\n  🇮🇹  Italiano 500 rodando em http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}\n`);
});
