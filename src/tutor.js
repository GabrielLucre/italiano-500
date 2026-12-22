// Tutor de conversa. O banco é a fonte da verdade; o modelo só conversa e reporta o que gravar.
//
// Provedores:
//  - claude: Claude Code headless (`claude -p`), usa sua assinatura. Uma SESSÃO POR AULA:
//    a 1ª mensagem cria a sessão com o estado completo do banco; as seguintes usam --resume e mandam
//    só a mensagem nova + um estado curto (o histórico vem do cache de prompt, bem mais barato).
//    Se a sessão sumir, ela é recriada a partir do banco.
//  - openrouter: API compatível com OpenAI. Sem sessão: manda o histórico da aula como mensagens
//    (prefixo estável, bom para cache) e o estado no fim.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './db.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SESSIONS_DIR = join(ROOT, 'data', 'sessions'); // cwd das sessões do Claude: não poluem seus projetos
mkdirSync(SESSIONS_DIR, { recursive: true });

export const PROVIDERS = ['claude', 'openrouter'];
/** Opções do Claude Code. Vale a escolha em Ajustes, depois o .env, depois Opus com esforço baixo:
 *  para conversa curta, pensar mais só atrasa a resposta. */
export const CLAUDE_MODELS = ['haiku', 'sonnet', 'opus', 'fable'];
export const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
export const claudeModel = () => store.getSetting('claude_model') || process.env.TUTOR_MODEL || 'opus';
export const claudeEffort = () => store.getSetting('claude_effort') || process.env.TUTOR_EFFORT || 'low';
export const currentProvider = () => store.getSetting('provider', process.env.TUTOR_PROVIDER || 'claude');

const SYSTEM = `Você é um tutor de conversação em italiano pelo método das 500 palavras mais frequentes.
O aluno é brasileiro. O progresso dele vem de um banco de dados: cada mensagem traz uma linha ESTADO
atualizada. Ela vale mais do que o que você lembra da conversa (revisões e edições acontecem fora do chat).

CONVERSA
- Fale sempre em italiano, usando quase só palavras muito frequentes.
  No começo (total < 100): frases curtas, presente, 1 ideia por frase. Aumente aos poucos.
- Palavra que o aluno provavelmente não conhece: tradução entre parênteses na 1ª vez. Ex.: "Ho fame (estou com fome)".
- O aluno pode misturar português quando não souber uma palavra. Isso não é erro.
- Se o aluno escreveu em italiano, comece com a frase dele corrigida numa linha própria: "✏️ <frase correta>".
  Palavras que vieram do português ou foram corrigidas ficam em **negrito**. Sem explicar gramática.
- Termine sempre com uma pergunta simples e completa. Nunca deixe uma frase sua no ar ("Io ho..."): parece que a resposta foi cortada.
  Para ajudar o aluno a responder, dê o começo numa última linha própria, exatamente assim: "💡 Comece com: Io ho…"
- Use naturalmente na conversa as palavras de "caixas_1_2".
- "faltam" são as próximas palavras da lista das 500 que ele ainda não usou, das mais frequentes para as menos.
  Traga 1 ou 2 por resposta, com tradução, e faça a pergunta de um jeito que ele precise usá-las para responder.
  Só as que cabem no assunto: não force nem anuncie a lista.
- Respostas curtas: no máximo 4 frases além da correção.
- Não fale de pronúncia: a interface tem botões de áudio e Forvo.
- Quando total ≥ 500, a gramática entra: 1 regra curta por aula.

- "erros" são enganos que ele costuma cometer (errado → certo). Crie chances naturais de ele acertar essas formas.
- Não faça revisão de vocabulário por perguntas ("Como se diz...?"): a interface mostra os flashcards.

SITUAÇÃO (só quando "missao" não é null)
- Você É o personagem de "papel", do início ao fim da aula, e a cena acontece agora. Continue corrigindo com ✏️ e usando 💡.
- "objetivos" é o que o ALUNO precisa conseguir fazer em italiano. Conduza a cena para dar chance ao próximo que falta,
  sem dizer qual é nem fazer por ele. Aceite respostas imperfeitas, desde que ele se faça entender.
- Quando todos estiverem feitos, encerre a cena com simpatia e, em português, elogie em 1 frase algo concreto que ele fez bem.

INÍCIO DE AULA (mensagem "[INICIAR AULA]")
- Cumprimente em italiano e comece a conversa (na situação, já como o personagem).
- Se total = 0, pergunte (em português simples) do que o aluno gosta de conversar.

COMANDOS DO ALUNO
PAUSA → explique em português · POR QUÊ? → explique a última correção em português ·
MAIS DIFÍCIL / MAIS FÁCIL → ajuste o nível e registre em ajustes_add.

REGISTRO NO BANCO (obrigatório, sempre no fim de TODA resposta)
Depois do texto, escreva exatamente um bloco assim:
\`\`\`db
{"usadas":[{"it":"mangiare","pt":"comer"}],"cards":[{"it":"ieri","pt":"ontem","frase":"Ieri ho mangiato la pizza.","forma":"ieri","frase_pt":"Ontem comi pizza."}],"erros":[{"errado":"io gostare","certo":"mi piace","tipo":"verbo"}],"objetivos":[],"tema":null,"ajustes_add":[],"ajustes_rm":[]}
\`\`\`
- usadas: palavras italianas que o ALUNO usou corretamente NA ÚLTIMA mensagem dele (não as suas).
  Use a forma de dicionário: verbo no infinitivo, substantivo/adjetivo no singular masculino ("ho mangiato" → avere, mangiare).
  Inclua artigos, preposições e pronomes também. Repetidas também entram (o banco conta repetições).
- cards: palavra que o aluno disse em português ou errou → vira flashcard. 
  "frase" = a frase do aluno JÁ CORRIGIDA, toda em italiano, curta (até 10 palavras) e contendo a palavra.
  "forma" = a palavra exatamente como aparece na frase (bere → "bevo"). "frase_pt" = tradução da frase.
- erros: cada engano de italiano da última mensagem dele, em trechos curtos (1 a 4 palavras). "certo" = o trecho exatamente
  como aparece na sua linha ✏️. tipo = verbo, artigo, preposição, concordância, vocabulário, ortografia ou ordem.
  Palavra em português no meio da frase NÃO é erro (é card). Acento ou maiúscula esquecidos também não.
- objetivos: números (1, 2, 3…) dos objetivos da missão que ele cumpriu NESTA mensagem; [] se nenhum ou sem missão.
- tema: assunto da conversa em 2–4 palavras em português, ou null.
- ajustes_add / ajustes_rm: se o aluno reclamar, pedir algo diferente ou repetir o mesmo erro 3 vezes,
  crie uma regra curta (ex.: "frases mais curtas", "reforçar il/la"). Para remover, repita o texto exato.
- Listas vazias quando não houver nada. JSON válido, numa linha só.`;

const REMINDER = '(Responda e termine com o bloco ```db```.)';

// ---------- contexto vindo do banco ----------
function shortState() {
  const { total, caixas_1_2, faltam, erros, ajustes, missao } = fullState();
  return { total, caixas_1_2, faltam, erros, ajustes, missao };
}
/** Sem "revisar": na interface quem revisa são os flashcards (o CLI ainda usa). */
function fullState() {
  const { revisar, missao, ...s } = store.tutorState();
  return { ...s, missao: missao && { papel: missao.papel, objetivos: missao.objetivos.map((o, i) => `${i + 1}. ${o.texto}${o.feito ? ' (feito)' : ''}`) } };
}
const asStudent = (text) => (text === '[INICIAR AULA]' ? text : `ALUNO: ${text}`);

/** Prompt completo, para começar (ou recriar) uma sessão: estado inteiro + o que já houve na aula. */
function fullPrompt(lesson, userText) {
  const history = store.lessonMessages(lesson.id)
    .map((m) => `${m.role === 'user' ? 'ALUNO' : 'TUTOR'}: ${m.content}`).join('\n\n');
  return `${history ? `CONVERSA ATÉ AGORA (aula ${lesson.id}, retomada)\n${history}\n\n` : ''}ESTADO (do banco)
${JSON.stringify(fullState())}

${asStudent(userText)}
${REMINDER}`;
}

// ---------- provedor: Claude Code ----------
const TURN_TIMEOUT = Number(process.env.TUTOR_TIMEOUT_MS || 180_000);

/** Chama fn(linha) para cada linha completa que chega em pedaços. */
function lineReader(fn) {
  let rest = '';
  return (chunk) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    for (const l of lines) if (l.trim()) fn(l);
  };
}

function runClaude(args, prompt, onDelta) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { cwd: SESSIONS_DIR, stdio: ['pipe', 'pipe', 'pipe'] });
    let final;
    let modelo = null;
    let noise = '';
    let expired = false;
    const timer = setTimeout(() => { expired = true; child.kill(); }, TURN_TIMEOUT);
    const read = lineReader((line) => {
      let ev;
      try { ev = JSON.parse(line); } catch { noise += `${line}\n`; return; }
      if (ev.type === 'system' && ev.model) modelo = ev.model;
      if (ev.type === 'result') final = ev;
      const d = ev.type === 'stream_event' && ev.event?.type === 'content_block_delta' && ev.event.delta;
      if (d?.type === 'text_delta') onDelta(d.text);
    });
    child.stdout.setEncoding('utf8').on('data', read);
    child.stderr.setEncoding('utf8').on('data', (d) => (noise += d));
    child.stdin.on('error', () => {}); // o processo pode morrer antes de ler o prompt; o 'close' explica
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`não consegui rodar o Claude Code (${e.message}). Ele está instalado e no PATH?`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      read('\n');
      if (expired) return reject(new Error('o Claude demorou demais para responder'));
      if (!final) return reject(new Error(`Claude saiu com código ${code}: ${noise.trim().slice(0, 400)}`));
      if (final.is_error) return reject(new Error(final.result || final.errors?.join('; ') || 'erro do Claude'));
      const u = final.usage || {};
      resolve({
        raw: final.result ?? '',
        modelo,
        uso: {
          entrada: u.input_tokens ?? 0,
          cache_lido: u.cache_read_input_tokens ?? 0,
          cache_gravado: u.cache_creation_input_tokens ?? 0,
          saida: u.output_tokens ?? 0,
          usd: final.total_cost_usd ?? null,
        },
      });
    });
    child.stdin.end(prompt);
  });
}

const claudeArgs = (system) => ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--tools', '', '--strict-mcp-config',
  '--setting-sources', '', '--system-prompt', system, '--model', claudeModel(), '--effort', claudeEffort()];

async function claudeTurn(lesson, userText, { onDelta, onReset }) {
  const base = claudeArgs(SYSTEM);

  if (process.env.TUTOR_SESSION === 'off') { // modo antigo, uma chamada isolada por mensagem
    return { ...(await runClaude([...base, '--no-session-persistence'], fullPrompt(lesson, userText), onDelta)), sessao: 'nenhuma' };
  }
  if (lesson.session_id) {
    try {
      const short = `ESTADO ${JSON.stringify(shortState())}\n\n${asStudent(userText)}\n${REMINDER}`;
      const r = await runClaude([...base, '--resume', lesson.session_id], short, onDelta);
      // total_cost_usd de uma sessão retomada é acumulado: guarda o total e registra só a diferença
      const key = `custo_sessao:${lesson.session_id}`;
      const before = Number(store.getSetting(key, 0));
      if (r.uso.usd != null) { store.setSetting(key, r.uso.usd); r.uso.usd = Math.max(0, r.uso.usd - before); }
      return { ...r, sessao: 'continuada' };
    } catch (e) {
      console.warn(`sessão ${lesson.session_id} não pôde ser retomada (${e.message}); recriando a partir do banco`);
      onReset(); // o que já apareceu na tela veio da tentativa que falhou
    }
  }
  const id = randomUUID();
  const r = await runClaude([...base, '--session-id', id], fullPrompt(lesson, userText), onDelta);
  store.setLessonSession(lesson.id, id);
  if (r.uso.usd != null) store.setSetting(`custo_sessao:${id}`, r.uso.usd);
  return { ...r, sessao: lesson.session_id ? 'recriada' : 'nova' };
}

// ---------- provedor: OpenRouter ----------
async function openrouterTurn(lesson, userText, { onDelta }) {
  const history = store.lessonMessages(lesson.id).slice(-40).map((m) => ({
    role: m.role === 'user' ? 'user' : 'assistant',
    content: m.role === 'user' ? asStudent(m.content) : m.content,
  }));
  return runOpenrouter([
    { role: 'system', content: SYSTEM },
    ...history,
    { role: 'user', content: `ESTADO (do banco)\n${JSON.stringify(fullState())}\n\n${asStudent(userText)}\n${REMINDER}` },
  ], onDelta);
}

async function runOpenrouter(messages, onDelta) {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key || key === 'CHAVE_AQUI') {
    throw new Error('OpenRouter sem chave: coloque OPENROUTER_API_KEY no arquivo .env e reinicie (npm start), ou volte o tutor para Claude em Ajustes.');
  }
  const providers = (process.env.OPENROUTER_PROVIDERS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(TURN_TIMEOUT),
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'x-title': 'Italiano 500' },
    body: JSON.stringify({
      model: process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4.1-flash-1214',
      messages,
      stream: true,
      provider: {
        ...(providers.length ? { order: providers, allow_fallbacks: false } : {}),
        data_collection: 'deny',
      },
      reasoning: { enabled: false },
      usage: { include: true },
    }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(`OpenRouter: ${json.error?.message || res.statusText}`);
  }
  let raw = '';
  let u = {};
  const read = lineReader((line) => {
    if (!line.startsWith('data:') || line.includes('[DONE]')) return; // o resto são comentários de keep-alive
    const ev = JSON.parse(line.slice(5));
    if (ev.error) throw new Error(`OpenRouter: ${ev.error.message}`);
    const text = ev.choices?.[0]?.delta?.content;
    if (text) { raw += text; onDelta(text); }
    if (ev.usage) u = ev.usage;
  });
  const decoder = new TextDecoder();
  for await (const chunk of res.body) read(decoder.decode(chunk, { stream: true }));
  read('\n');
  return {
    raw,
    uso: {
      entrada: (u.prompt_tokens ?? 0) - (u.prompt_tokens_details?.cached_tokens ?? 0),
      cache_lido: u.prompt_tokens_details?.cached_tokens ?? 0,
      cache_gravado: 0,
      saida: u.completion_tokens ?? 0,
      usd: u.cost ?? null,
    },
    sessao: 'nenhuma',
  };
}

/** Pedido avulso ao modelo escolhido, fora da aula (mini-histórias). */
export function completar(system, prompt) {
  if (currentProvider() === 'openrouter') return runOpenrouter([{ role: 'system', content: system }, { role: 'user', content: prompt }], () => {});
  return runClaude([...claudeArgs(system), '--no-session-persistence'], prompt, () => {});
}

// ---------- resposta → tela ----------
const DB_FENCE = '```db';
/** Repassa o texto conforme chega, sem deixar aparecer o bloco ```db``` (nem o começo dele). */
export function visibleStream(onText) {
  let raw = '';
  let sent = 0;
  return {
    push(delta) {
      raw += delta;
      let end = raw.indexOf(DB_FENCE);
      if (end < 0) {
        end = raw.length;
        for (let n = Math.min(DB_FENCE.length - 1, raw.length); n > 0; n--) {
          if (DB_FENCE.startsWith(raw.slice(-n))) { end -= n; break; }
        }
      }
      if (end > sent) { onText(raw.slice(sent, end)); sent = end; }
    },
    reset() { raw = ''; sent = 0; },
  };
}

// ---------- resposta → banco ----------
export function parseReply(raw) {
  const m = raw.match(/```db\s*([\s\S]*?)```/);
  let data = {};
  let ok = false;
  if (m) {
    try { data = JSON.parse(m[1].trim()); ok = true; } catch { /* bloco malformado */ }
  }
  const text = raw.replace(/```db[\s\S]*?(```|$)/, '').trim();
  return { text, data, ok };
}

function apply(data, text, lessonId) {
  const arr = (x) => (Array.isArray(x) ? x : []);
  const meta = { novas: [], extras: [], usadas: [], cards: [], revisoes: [], ajustes: [], erros: [], objetivos: [] };
  for (const w of arr(data.usadas)) {
    if (!w?.it) continue;
    const { nova, essencial } = store.useWord({ it: w.it, pt: w.pt });
    (essencial ? meta.novas : nova ? meta.extras : meta.usadas).push(String(w.it).toLowerCase());
  }
  for (const c of arr(data.cards)) {
    const it = c?.it && store.addCard({ it: c.it, pt: c.pt, example: c.frase, form: c.forma, example_pt: c.frase_pt });
    if (it) meta.cards.push(it);
  }
  const frase = text.match(/^✏️\s*(.+)$/m)?.[1].replace(/\*\*/g, '');
  for (const e of arr(data.erros)) {
    if (store.addMistake({ errado: e?.errado, certo: e?.certo, tipo: e?.tipo, frase, lessonId })) meta.erros.push({ errado: e.errado, certo: e.certo });
  }
  meta.objetivos = store.completeObjectives(lessonId, arr(data.objetivos).map(Number));
  for (const r of arr(data.revisoes)) {
    try { meta.revisoes.push({ ...store.reviewWord(r.it, !!r.ok), ok: !!r.ok }); } catch { /* palavra desconhecida */ }
  }
  for (const a of arr(data.ajustes_add)) { store.addAdjustment(a); meta.ajustes.push(`+ ${a}`); }
  for (const a of arr(data.ajustes_rm)) { store.removeAdjustment(a); meta.ajustes.push(`− ${a}`); }
  if (data.tema) store.setLessonTopic(data.tema);
  meta.total = store.stats().total;
  return meta;
}

/** Um turno de conversa. Grava a mensagem do aluno, a resposta do tutor e as palavras.
 *  onText recebe o texto conforme chega; onReset avisa para descartar o que já chegou. */
export async function chat(userText, { onText = () => {}, onReset = () => {} } = {}) {
  const lesson = store.startLesson();
  const provider = currentProvider();
  const turn = provider === 'openrouter' ? openrouterTurn : claudeTurn;
  const out = visibleStream(onText);
  const r = await turn(lesson, userText, { onDelta: out.push, onReset: () => { out.reset(); onReset(); } });
  const { text, data, ok } = parseReply(r.raw);
  if (!text) throw new Error('o tutor respondeu vazio'); // se falhar, nada é gravado e dá para reenviar
  if (userText !== '[INICIAR AULA]') store.addMessage(lesson.id, 'user', userText);
  const meta = { ...apply(data, text, lesson.id), db_ok: ok, provider, modelo: r.modelo, sessao: r.sessao, uso: r.uso };
  store.addMessage(lesson.id, 'tutor', text, meta);
  return { lesson: lesson.id, text, meta };
}
