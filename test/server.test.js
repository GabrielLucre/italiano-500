import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const procs = [];
function boot(port, env = {}) {
  const p = spawn(process.execPath, ['server.js'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: {
    PATH: process.env.PATH, PORT: port, ITALIANO_DB: join(mkdtempSync(join(tmpdir(), 'it500-')), 't.db'),
    CLAUDE_BIN: join(root, 'test/claude-falso.js'), TUTOR_PROVIDER: 'claude',
    VOZ_CMD: `${process.execPath} ${join(root, 'test/voz-falsa.js')}`, ...env } });
  procs.push(p);
  return new Promise((ok, no) => { p.stdout.on('data', (d) => /rodando/.test(d) && ok()); p.on('exit', (c) => no(new Error(`saiu ${c}`))); });
}
const A = 'http://127.0.0.1:5971';
const B = 'http://127.0.0.1:5972';
const C = 'http://127.0.0.1:5973';
const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const turn = async (text, base = A) => (await (await post(`${base}/api/chat`, { text })).text()).trim().split('\n').map((l) => JSON.parse(l));

before(() => Promise.all([boot(5971), boot(5972, { APP_PASSWORD: 'segredo' }), boot(5973, { CLAUDE_FALHA: '1', VOZ: 'off' })]));
after(() => procs.forEach((p) => p.kill()));

test('se a 1ª resposta falha, a aula não fica aberta', async () => {
  const r = await (await post(`${C}/api/lesson/start`, { topic: 'x' })).text();
  assert.match(r, /limite atingido/);
  assert.equal((await (await fetch(`${C}/api/lesson`)).json()).lesson, null);
});

test('aula: texto ao vivo sem o bloco db, e registro no banco', async () => {
  await (await post(`${A}/api/lesson/start`, { topic: 'comida' })).text();
  const ev = await turn('Mangio la pizza');
  const shown = ev.filter((e) => e.tipo === 'texto').map((e) => e.texto).join('');
  const fim = ev.at(-1);
  assert.ok(ev.length > 3);
  assert.ok(!shown.includes('`') && shown.trim() === fim.text);
  assert.deepEqual([fim.meta.novas, fim.meta.extras, fim.meta.cards, fim.meta.total], [['mangiare'], ['zaino'], ['bere'], 1]);
  const { cards } = await (await fetch(`${A}/api/review`)).json();
  assert.equal(cards[0].treino.forma, 'bevo');
});

test('sessão perdida: descarta o que apareceu e recria', async () => {
  const ev = await turn('SESSAO-PERDIDA');
  const reset = ev.findIndex((e) => e.tipo === 'reinicio');
  assert.ok(reset > 0);
  assert.equal(ev.at(-1).meta.sessao, 'recriada');
});

test('falha não grava a mensagem; resposta sem bloco é sinalizada', async () => {
  const n = async () => (await (await fetch(`${A}/api/lesson`)).json()).messages.length;
  const before = await n();
  // com sessão aberta a 1ª tentativa falha, recria e falha de novo
  assert.equal((await turn('FALHA')).at(-1).tipo, 'erro');
  assert.equal(await n(), before);
  assert.equal((await turn('SEM-BLOCO')).at(-1).meta.db_ok, false);
});

test('um turno por vez; encerrar espera', async () => {
  const first = turn('LENTO');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal((await post(`${A}/api/chat`, { text: 'oi' })).status, 409);
  assert.equal((await post(`${A}/api/lesson/end`, {})).status, 409);
  assert.equal((await (await fetch(`${A}/api/lesson`)).json()).respondendo.texto, 'LENTO');
  assert.equal((await first).at(-1).tipo, 'fim');
});

test('modelo e esforço: salvos, validados e passados ao Claude', async () => {
  const set = async (b) => (await (await post(`${A}/api/settings`, b)).json()).claude;
  assert.equal((await turn('oi')).at(-1).meta.modelo, 'opus/low'); // padrão
  await set({ model: 'sonnet', effort: 'medium' });
  const c = await set({ model: '--perigoso', effort: 'infinito' }); // inválidos são ignorados
  assert.deepEqual([c.model, c.effort], ['sonnet', 'medium']);
  assert.equal((await turn('oi')).at(-1).meta.modelo, 'sonnet/medium');
});

test('erros da conversa vão para o caderno com a frase corrigida', async () => {
  const { meta } = (await turn('Io mangia la pizza')).at(-1);
  assert.deepEqual(meta.erros, [{ errado: 'io mangia', certo: 'mangio' }]);
  const [m] = await (await fetch(`${A}/api/mistakes`)).json();
  assert.equal(m.frase, 'Mangio la pizza.');
  assert.equal((await post(`${A}/api/mistakes/${m.id}`, { ok: true })).status, 200);
});

test('situação: a missão acompanha a aula', async () => {
  await (await post(`${A}/api/lesson/end`, {})).json();
  await (await post(`${A}/api/lesson/start`, { situacao: 'bar' })).text();
  assert.deepEqual((await turn('Un cornetto')).at(-1).meta.objetivos, ['Pedir algo para comer']);
  const { missao } = await (await fetch(`${A}/api/lesson`)).json();
  assert.deepEqual(missao.objetivos.map((o) => o.feito), [false, true, false]);
});

test('histórias: cria, descarta partes inválidas e recusa resposta quebrada', async () => {
  const h = await (await post(`${A}/api/stories`, { tema: 'gato' })).json();
  assert.deepEqual([h.frases.length, h.novas.length, h.perguntas.length], [4, 1, 1]);
  await post(`${A}/api/stories/${h.id}`, { acertos: 50 });
  assert.equal((await (await fetch(`${A}/api/stories`)).json())[0].acertos, 1);
  assert.match((await (await post(`${A}/api/stories`, { tema: 'QUEBRADA' })).json()).error, /formato inválido/);
  assert.equal((await fetch(`${A}/api/stories/999`)).status, 404);
});

test('entradas inválidas', async () => {
  assert.equal((await fetch(`${A}/api/words`, { method: 'POST', body: '{"it":"x"}' })).status, 415); // text/plain, como outro site mandaria
  assert.equal((await post(`${A}/api/words`, { it: ' ' })).status, 400);
  assert.equal((await fetch(`${A}/api/lessons/999`)).status, 404);
  const badHost = await new Promise((ok) => request(`${A}/api/stats`, { headers: { host: 'site-malicioso.com' } }, (r) => ok(r.statusCode)).end());
  assert.equal(badHost, 403);
  assert.equal((await fetch(`${A}/..%2fserver.js`)).status, 403);
});

test('senha: bloqueia, entra com cookie e limita tentativas', async () => {
  assert.equal((await fetch(`${B}/api/stats`)).status, 401);
  assert.equal((await fetch(`${B}/`)).status, 200);
  const ok = await post(`${B}/api/login`, { senha: 'segredo' });
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(`${B}/api/stats`, { headers: { cookie } })).status, 200);
  assert.equal((await fetch(`${B}/api/stats`, { headers: { cookie: `${cookie}x` } })).status, 401);
  assert.equal((await fetch(`${B}/api/stats`, { headers: { cookie: 'italiano500=9999999999999.abc' } })).status, 401);
  for (let i = 0; i < 10; i++) assert.equal((await post(`${B}/api/login`, { senha: 'x' })).status, 401);
  assert.equal((await post(`${B}/api/login`, { senha: 'segredo' })).status, 429);
});

test('voz: fala, transcreve, repassa erros e se recupera se o processo morrer', async () => {
  const falar = (texto) => post(`${A}/api/voz/falar`, { texto, velocidade: 1 });
  const ouvir = (body, type = 'audio/webm') => fetch(`${A}/api/voz/ouvir`, { method: 'POST', headers: { 'content-type': type }, body });
  const [lenta, rapida] = await Promise.all([falar('lenta'), falar('rápida')]);
  assert.deepEqual([await lenta.text(), await rapida.text()], ['wav:lenta', 'wav:rápida']);
  assert.equal(rapida.headers.get('content-type'), 'audio/wav');
  assert.deepEqual(await (await ouvir('som')).json(), { texto: 'ciao' });
  assert.match((await (await ouvir('ruim')).json()).error, /áudio inválido/);
  assert.equal((await ouvir('som', 'text/plain')).status, 415);
  assert.equal((await falar(' ')).status, 400);
  assert.equal((await falar('MORRA')).status, 500);
  assert.equal((await falar('de volta')).status, 200);
});

test('voz: exige login e avisa quando não está instalada', async () => {
  assert.equal((await post(`${B}/api/voz/falar`, { texto: 'ciao' })).status, 401);
  assert.deepEqual(await (await fetch(`${C}/api/voz`)).json(), { disponivel: false });
  assert.equal((await post(`${C}/api/voz/falar`, { texto: 'ciao' })).status, 503);
});

test('não abre na rede sem senha', async () => {
  await assert.rejects(boot(5974, { HOST: '0.0.0.0' }), /saiu 1/);
});
