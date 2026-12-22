// Servidor local: API JSON + arquivos da interface. Sem dependências além do Node.
import { createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './src/db.js';
import { createAuth, isLocalHost, isLoopback } from './src/auth.js';
import { criarHistoria } from './src/historias.js';
import { SITUACOES } from './src/situacoes.js';
import * as voz from './src/voz.js';
import { chat, CLAUDE_EFFORTS, CLAUDE_MODELS, claudeEffort, claudeModel, currentProvider, PROVIDERS } from './src/tutor.js';

const PORT = Number(process.env.PORT || 5050);
const HOST = process.env.HOST || '127.0.0.1';
const TLS = process.env.HTTPS_CERT && process.env.HTTPS_KEY
  ? { cert: process.env.HTTPS_CERT, key: process.env.HTTPS_KEY, port: Number(process.env.HTTPS_PORT || 5443) } : null;
const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), 'public');
const MAX_BODY = 1_000_000;
const MAX_AUDIO = 10_000_000;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};

const auth = createAuth(process.env.APP_PASSWORD);
if (!auth && (TLS || !isLoopback(HOST))) {
  console.error('\n  Para abrir o app na rede, defina uma senha: APP_PASSWORD no .env (ou use `npm run celular`).\n');
  process.exit(1);
}

const httpError = (status, msg) => Object.assign(new Error(msg), { status });

// ---------- turno do tutor (um por vez, transmitido ao vivo) ----------
let running = null; // { texto } enquanto o tutor responde
/** Responde em NDJSON: {tipo:'texto'|'reinicio'|'fim'|'erro'}. Se a página fechar no meio, o turno termina e fica gravado. */
async function streamTurn(res, text) {
  if (running) throw httpError(409, 'o tutor ainda está respondendo');
  running = { texto: text };
  const write = (o) => { if (!res.destroyed) res.write(`${JSON.stringify(o)}\n`); };
  try {
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
    const r = await chat(text, {
      onText: (texto) => write({ tipo: 'texto', texto }),
      onReset: () => write({ tipo: 'reinicio' }),
    });
    write({ tipo: 'fim', ...r });
  } catch (e) {
    console.error(e);
    store.discardEmptyLesson();
    write({ tipo: 'erro', erro: e.message });
  } finally {
    running = null;
    res.end();
  }
}

let criando = false; // uma história por vez
const routes = [
  ['GET', '/api/stats', () => store.stats()],
  ['GET', '/api/state', () => store.tutorState()],
  ['GET', '/api/lesson', () => {
    const l = store.currentLesson();
    return { lesson: l, messages: l ? store.lessonMessages(l.id) : [], missao: store.missionOf(l), respondendo: running };
  }],
  ['POST', '/api/lesson/start', (_, b, __, res) => {
    if (running) throw httpError(409, 'o tutor ainda está respondendo');
    const open = store.currentLesson();
    if (open && store.lessonMessages(open.id).length) throw httpError(409, 'já existe uma aula aberta: recarregue a página');
    if (open) store.discardEmptyLesson(); // aberta pelo terminal ou por uma tentativa que falhou
    store.startLesson(b.topic, b.situacao);
    store.setLessonTopic(b.topic);
    return streamTurn(res, '[INICIAR AULA]');
  }],
  ['POST', '/api/lesson/end', () => {
    if (running) throw httpError(409, 'espere o tutor terminar de responder');
    return store.endLesson();
  }],
  ['POST', '/api/chat', (_, b, __, res) => {
    if (typeof b.text !== 'string' || !b.text.trim()) throw httpError(400, 'mensagem vazia');
    return streamTurn(res, b.text.trim());
  }],
  ['GET', '/api/lessons', () => store.listLessons()],
  ['GET', /^\/api\/lessons\/(\d+)$/, ([id]) => {
    const l = store.lessonSummary(+id);
    if (!l) throw httpError(404, 'aula não encontrada');
    return { ...l, messages: store.lessonMessages(+id) };
  }],
  ['GET', '/api/words', (_, __, q) => store.listWords({ q: q.get('q') || '', filter: q.get('filter') || 'all' })],
  ['POST', '/api/words', (_, b) => {
    if (!String(b.it ?? '').trim()) throw httpError(400, 'escreva a palavra em italiano');
    if (b.counted) store.useWord(b);
    if (b.card || !b.counted) store.addCard(b);
    return { ok: true };
  }],
  ['PATCH', /^\/api\/words\/(\d+)$/, ([id], b) => store.updateWord(+id, b)],
  ['DELETE', /^\/api\/words\/(\d+)$/, ([id]) => { store.deleteWord(+id); return { ok: true }; }],
  ['GET', '/api/map', () => store.wordMap()],
  ['GET', '/api/review', () => store.reviewDeck()],
  ['POST', '/api/review', (_, b) => store.syncReviews(b.reviews)],
  ['GET', '/api/situacoes', () => SITUACOES.map(({ id, icone, nome, objetivos }) => ({ id, icone, nome, objetivos }))],
  ['GET', '/api/mistakes', () => store.listMistakes()],
  ['POST', /^\/api\/mistakes\/(\d+)$/, ([id], b) => { store.answerMistake(+id, !!b.ok); return { ok: true }; }],
  ['DELETE', /^\/api\/mistakes\/(\d+)$/, ([id]) => { store.deleteMistake(+id); return { ok: true }; }],
  ['GET', '/api/stories', () => store.listStories()],
  ['POST', '/api/stories', async (_, b) => {
    if (criando) throw httpError(409, 'já há uma história sendo escrita');
    criando = true;
    try { return await criarHistoria(String(b.tema ?? '').trim().slice(0, 200)); } finally { criando = false; }
  }],
  ['GET', /^\/api\/stories\/(\d+)$/, ([id]) => store.getStory(+id)],
  ['POST', /^\/api\/stories\/(\d+)$/, ([id], b) => {
    const { perguntas } = store.getStory(+id);
    store.answerStory(+id, Math.max(0, Math.min(perguntas.length, Math.trunc(Number(b.acertos)) || 0)));
    return { ok: true };
  }],
  ['DELETE', /^\/api\/stories\/(\d+)$/, ([id]) => { store.deleteStory(+id); return { ok: true }; }],
  ['GET', '/api/voz', () => ({ disponivel: voz.disponivel })],
  ['POST', '/api/voz/preparar', async () => { await voz.preparar(['ouvir']); return { ok: true }; }],
  ['POST', '/api/voz/falar', async (_, b, __, res) => {
    const texto = String(b.texto ?? '').trim();
    if (!texto || texto.length > 3000) throw httpError(400, 'texto vazio ou longo demais para ler');
    const v = Math.min(1.5, Math.max(0.3, Number(b.velocidade) || 1));
    send(res, 200, await voz.falar(texto, v), 'audio/wav');
  }],
  ['POST', '/api/voz/ouvir', async (_, audio) => {
    if (!Buffer.isBuffer(audio) || !audio.length) throw httpError(400, 'gravação vazia');
    return { texto: await voz.ouvir(audio) };
  }],
  ['GET', '/api/adjustments', () => store.listAdjustments()],
  ['POST', '/api/adjustments', (_, b) => { store.addAdjustment(b.text); return store.listAdjustments(); }],
  ['DELETE', /^\/api\/adjustments\/(\d+)$/, ([id]) => { store.removeAdjustment(id); return store.listAdjustments(); }],
  ['GET', '/api/settings', () => settings()],
  ['POST', '/api/settings', (_, b) => {
    if (b.provider && PROVIDERS.includes(b.provider)) store.setSetting('provider', b.provider);
    if (CLAUDE_MODELS.includes(b.model)) store.setSetting('claude_model', b.model);
    if (CLAUDE_EFFORTS.includes(b.effort)) store.setSetting('claude_effort', b.effort);
    if (b.metas) store.setDailyGoals(b.metas);
    return settings();
  }],
  ['POST', '/api/import', (_, b) => store.importSalvar(String(b.text || ''))],
];

function settings() {
  const key = process.env.OPENROUTER_API_KEY;
  return {
    metas: store.dailyGoals(),
    provider: currentProvider(),
    providers: PROVIDERS,
    openrouter: { configured: !!key && key !== 'CHAVE_AQUI', model: process.env.OPENROUTER_MODEL || null },
    claude: { model: claudeModel(), effort: claudeEffort(), models: CLAUDE_MODELS, efforts: CLAUDE_EFFORTS },
  };
}

async function readBody(req, audio) {
  // exigir JSON impede que formulários e fetch "simples" de outros sites gravem aqui (o navegador pediria CORS)
  const type = req.headers['content-type'] ?? '';
  if (!(audio ? /^audio\//i : /^application\/json\b/i).test(type)) throw httpError(415, audio ? 'envie áudio' : 'envie JSON');
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > (audio ? MAX_AUDIO : MAX_BODY)) throw httpError(413, 'conteúdo grande demais');
    chunks.push(c);
  }
  if (audio) return Buffer.concat(chunks);
  if (!size) return {};
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw httpError(400, 'JSON inválido'); }
  if (!body || typeof body !== 'object') throw httpError(400, 'JSON inválido');
  return body;
}

const send = (res, status, data, type = 'application/json', headers = {}) => {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
  res.end(type === 'application/json' ? JSON.stringify(data) : data);
};

async function serveFile(res, pathname) {
  // certificado público da autoridade local, para instalar no celular (ver celular.js)
  if (pathname === '/italiano-ca.crt' && process.env.HTTPS_CA) {
    return send(res, 200, await readFile(process.env.HTTPS_CA), 'application/x-x509-ca-cert');
  }
  const file = normalize(join(PUBLIC, pathname === '/' ? 'index.html' : pathname));
  if (!file.startsWith(PUBLIC + sep)) return send(res, 403, 'proibido', 'text/plain');
  const data = await readFile(file).catch(() => null);
  if (data) return send(res, 200, data, TYPES[extname(file)] || 'application/octet-stream');
  if (extname(file)) return send(res, 404, 'não encontrado', 'text/plain; charset=utf-8');
  return send(res, 200, await readFile(join(PUBLIC, 'index.html')), TYPES['.html']);
}

async function handle(req, res) {
  try {
    const url = new URL(req.url, 'http://x');
    const pathname = decodeURIComponent(url.pathname);
    if (!auth && !isLocalHost(req)) {
      return send(res, 403, { error: 'acesso por outro endereço exige senha: defina APP_PASSWORD no .env' });
    }
    if (!pathname.startsWith('/api/')) return await serveFile(res, pathname);

    if (auth && req.method === 'POST' && pathname === '/api/login') {
      return send(res, 200, { ok: true }, 'application/json', { 'set-cookie': auth.login(req, (await readBody(req)).senha) });
    }
    if (auth && !auth.isLogged(req)) return send(res, 401, { error: 'faça login', login: true });
    if (pathname.startsWith('/api/voz/') && !voz.disponivel) throw httpError(503, 'a voz do computador não está instalada (falta o uv)');
    const body = ['POST', 'PATCH'].includes(req.method) ? await readBody(req, pathname === '/api/voz/ouvir') : {};

    for (const [method, path, fn] of routes) {
      if (method !== req.method) continue;
      const m = typeof path === 'string' ? (path === pathname ? [] : null) : pathname.match(path)?.slice(1);
      if (!m) continue;
      const data = await fn(m, body, url.searchParams, res);
      return res.headersSent ? undefined : send(res, 200, data);
    }
    return send(res, 404, { error: 'rota não encontrada' });
  } catch (e) {
    if (!e.status) console.error(e);
    if (res.headersSent) return res.end();
    send(res, e.status || (e instanceof URIError ? 400 : 500), { error: e.message });
  }
}

function listen(server, port, host) {
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE'
      ? `\n  A porta ${port} já está em uso. O app já está aberto em outro terminal? Feche-o ou mude a porta no .env.\n` : e);
    process.exit(1);
  });
  return new Promise((ok) => server.listen(port, host, ok));
}

await listen(createServer(handle), PORT, HOST);
console.log(`\n  🇮🇹  Italiano 500 rodando em http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
if (TLS) {
  await listen(createTlsServer({ cert: readFileSync(TLS.cert), key: readFileSync(TLS.key) }, handle), TLS.port, '0.0.0.0');
}
if (auth) console.log('  🔒  Protegido por senha (APP_PASSWORD)');
console.log('');
