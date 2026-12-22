// Banco de dados (SQLite nativo do Node) e todas as regras de progresso.
// Server e CLI usam só este módulo: o banco é a única fonte da verdade.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAROLE, entradaDe } from './parole.js';
import { situacaoDe } from './situacoes.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DB_PATH = process.env.ITALIANO_DB || join(ROOT, 'data', 'italiano.db');
mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 3000;

CREATE TABLE IF NOT EXISTS lessons (
  id          INTEGER PRIMARY KEY,
  topic       TEXT,
  started_at  TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at    TEXT
);

CREATE TABLE IF NOT EXISTS words (
  id             INTEGER PRIMARY KEY,
  it             TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pt             TEXT,
  example        TEXT,
  counted        INTEGER NOT NULL DEFAULT 0,  -- 1 = o aluno já usou corretamente (conta no 500)
  uses           INTEGER NOT NULL DEFAULT 0,
  first_lesson   INTEGER REFERENCES lessons(id),
  counted_at     TEXT,
  last_used_at   TEXT,
  box            INTEGER,                     -- flashcard: 1..5 (5 = aprendida), NULL = sem cartão
  last_review_at TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS events (
  id        INTEGER PRIMARY KEY,
  word_id   INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
  lesson_id INTEGER REFERENCES lessons(id),
  kind      TEXT NOT NULL,                    -- use | new | card | review_ok | review_fail
  at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY,
  lesson_id  INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  role       TEXT NOT NULL,                   -- user | tutor
  content    TEXT NOT NULL,
  meta       TEXT,                            -- JSON com o que foi gravado no banco nesse turno
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS adjustments (
  id         INTEGER PRIMARY KEY,
  text       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- caderno de erros: o que o aluno escreveu e o certo
CREATE TABLE IF NOT EXISTS mistakes (
  id         INTEGER PRIMARY KEY,
  errado     TEXT NOT NULL COLLATE NOCASE,
  certo      TEXT NOT NULL COLLATE NOCASE,
  tipo       TEXT,
  frase      TEXT,                            -- frase inteira já corrigida
  vezes      INTEGER NOT NULL DEFAULT 1,
  acertos    INTEGER NOT NULL DEFAULT 0,      -- acertos seguidos no treino; 3 = dominado
  lesson_id  INTEGER REFERENCES lessons(id) ON DELETE SET NULL,
  last_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (errado, certo)
);

CREATE TABLE IF NOT EXISTS stories (
  id         INTEGER PRIMARY KEY,
  titulo     TEXT NOT NULL,
  conteudo   TEXT NOT NULL,                   -- JSON: frases, novas, perguntas
  acertos    INTEGER,                         -- NULL = ainda não respondeu às perguntas
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS events_at ON events(at);
CREATE INDEX IF NOT EXISTS messages_lesson ON messages(lesson_id);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);
`);

// migrações simples para bancos criados por versões anteriores
const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
if (!cols('lessons').includes('session_id')) db.exec('ALTER TABLE lessons ADD COLUMN session_id TEXT');
for (const col of ['situacao', 'objetivos']) if (!cols('lessons').includes(col)) db.exec(`ALTER TABLE lessons ADD COLUMN ${col} TEXT`);
for (const [col, tipo] of [
  ['freq', 'INTEGER'],     // posição na lista das 500 (NULL = palavra extra, não conta na meta)
  ['form', 'TEXT'],        // forma em que a palavra aparece no exemplo ("bevo" para bere)
  ['example_pt', 'TEXT'],  // tradução do exemplo
]) if (!cols('words').includes(col)) db.exec(`ALTER TABLE words ADD COLUMN ${col} ${tipo}`);
// id gerado no aparelho: revisões feitas offline podem ser reenviadas sem contar duas vezes
if (!cols('events').includes('client_id')) db.exec('ALTER TABLE events ADD COLUMN client_id TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS events_client ON events(client_id)');

export const getSetting = (key, fallback = null) =>
  db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? fallback;
export const setSetting = (key, value) =>
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));

export const GOAL = 500;
// Intervalo de revisão em dias por caixa (equivalente ao 1/2/4/8 aulas da skill original).
export const BOX_DAYS = { 1: 0, 2: 2, 3: 4, 4: 8 };
const MAX_ADJUSTMENTS = 10;

const one = (sql, ...p) => db.prepare(sql).get(...p);
const all = (sql, ...p) => db.prepare(sql).all(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);

const clean = (s) => (s ?? '').toString().trim();
const normWord = (s) => clean(s).toLowerCase().replace(/[’‘`]/g, "'").replace(/[.,!?;:"“”«»]+/g, '').replace(/\s+/g, ' ');

const fail = (status, msg) => Object.assign(new Error(msg), { status });

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

// a lista pode mudar entre versões: a posição é recalculada ao abrir o banco
for (const w of all('SELECT id, it, freq FROM words')) {
  const n = entradaDe(w.it)?.n ?? null;
  if (n !== w.freq) run('UPDATE words SET freq = ? WHERE id = ?', n, w.id);
}

// ---------- aulas ----------
export function currentLesson() {
  return one('SELECT * FROM lessons WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1') ?? null;
}

export function startLesson(topic = null, situacao = null) {
  const open = currentLesson();
  if (open) return open;
  const { lastInsertRowid } = run('INSERT INTO lessons (topic, situacao) VALUES (?, ?)', clean(topic) || null, situacaoDe(situacao)?.id ?? null);
  return one('SELECT * FROM lessons WHERE id = ?', lastInsertRowid);
}

export function endLesson() {
  const l = currentLesson();
  if (!l) return null;
  run("UPDATE lessons SET ended_at = datetime('now') WHERE id = ?", l.id);
  return lessonSummary(l.id);
}

/** Aula aberta em que o tutor nunca respondeu (ex.: a 1ª chamada falhou): some, para poder recomeçar. */
export function discardEmptyLesson() {
  const l = currentLesson();
  if (!l || one('SELECT 1 FROM messages WHERE lesson_id = ?', l.id) || one('SELECT 1 FROM events WHERE lesson_id = ?', l.id)
    || one('SELECT 1 FROM words WHERE first_lesson = ?', l.id)) return;
  run('DELETE FROM lessons WHERE id = ?', l.id);
}

export function lessonSummary(id) {
  const l = one('SELECT * FROM lessons WHERE id = ?', id);
  if (!l) return null;
  const novas = all(`SELECT w.it, w.pt FROM events e JOIN words w ON w.id = e.word_id
                     WHERE e.lesson_id = ? AND e.kind = 'new' ORDER BY e.id`, id);
  const cards = all(`SELECT DISTINCT w.it, w.pt FROM events e JOIN words w ON w.id = e.word_id
                     WHERE e.lesson_id = ? AND e.kind = 'card'`, id);
  const msgs = one("SELECT COUNT(*) n FROM messages WHERE lesson_id = ? AND role = 'user'", id).n;
  const erros = all('SELECT errado, certo FROM mistakes WHERE lesson_id = ? ORDER BY last_at', id);
  return { ...l, novas, cards, erros, missao: missionOf(l), mensagens: msgs };
}

/** Situação da aula com os objetivos já cumpridos, ou null em conversa livre. */
export function missionOf(lesson) {
  const s = situacaoDe(lesson?.situacao);
  if (!s) return null;
  const feitos = JSON.parse(lesson.objetivos || '[]');
  return { ...s, objetivos: s.objetivos.map((texto, i) => ({ texto, feito: feitos.includes(i + 1) })) };
}
/** Marca objetivos (1, 2, 3…) da aula. Devolve os textos dos que são novos. */
export function completeObjectives(lessonId, numeros) {
  const l = one('SELECT * FROM lessons WHERE id = ?', lessonId);
  const m = missionOf(l);
  if (!m) return [];
  const novos = [...new Set(numeros)].filter((n) => Number.isInteger(n) && m.objetivos[n - 1] && !m.objetivos[n - 1].feito);
  if (novos.length) run('UPDATE lessons SET objetivos = ? WHERE id = ?', JSON.stringify([...JSON.parse(l.objetivos || '[]'), ...novos]), lessonId);
  return novos.map((n) => m.objetivos[n - 1].texto);
}

export function listLessons() {
  return all(`SELECT l.*,
      (SELECT COUNT(*) FROM events e WHERE e.lesson_id = l.id AND e.kind = 'new') AS novas,
      (SELECT COUNT(*) FROM messages m WHERE m.lesson_id = l.id AND m.role = 'user') AS mensagens
    FROM lessons l ORDER BY l.id DESC`);
}

export const setLessonSession = (lessonId, sessionId) =>
  run('UPDATE lessons SET session_id = ? WHERE id = ?', sessionId, lessonId);

export function setLessonTopic(topic) {
  const l = currentLesson();
  if (l && clean(topic)) run('UPDATE lessons SET topic = ? WHERE id = ?', clean(topic), l.id);
}

// ---------- palavras ----------
function upsertWord({ it, pt, example, form, example_pt }) {
  const key = normWord(it);
  if (!key) return null;
  let w = one('SELECT * FROM words WHERE it = ?', key);
  if (!w) {
    const { lastInsertRowid } = run('INSERT INTO words (it, pt, first_lesson, freq) VALUES (?, ?, ?, ?)',
      key, clean(pt) || null, currentLesson()?.id ?? null, entradaDe(key)?.n ?? null);
    w = one('SELECT * FROM words WHERE id = ?', lastInsertRowid);
  } else if (clean(pt) && !w.pt) run('UPDATE words SET pt = ? WHERE id = ?', clean(pt), w.id);
  // exemplo, forma e tradução andam juntos: trocar só o exemplo deixaria os outros dois errados
  if (clean(example)) {
    run('UPDATE words SET example = ?, form = ?, example_pt = ? WHERE id = ?',
      clean(example), clean(form) || null, clean(example_pt) || null, w.id);
  }
  return one('SELECT * FROM words WHERE id = ?', w.id);
}

const logEvent = (wordId, kind) => run('INSERT INTO events (word_id, lesson_id, kind) VALUES (?, ?, ?)',
  wordId, currentLesson()?.id ?? null, kind);

/** O aluno usou a palavra corretamente numa frase dele.
 *  nova = primeira vez; essencial = essa primeira vez fez o contador das 500 subir. */
export function useWord(word) {
  return tx(() => {
    const w = upsertWord(word);
    if (!w) return { nova: false, essencial: false };
    const isNew = !w.counted;
    const essencial = isNew && w.freq != null && !one('SELECT 1 FROM words WHERE counted = 1 AND freq = ?', w.freq);
    run(`UPDATE words SET uses = uses + 1, last_used_at = datetime('now'),
           counted = 1, counted_at = COALESCE(counted_at, datetime('now')) WHERE id = ?`, w.id);
    logEvent(w.id, isNew ? 'new' : 'use');
    return { nova: isNew, essencial };
  });
}

/** O aluno usou português no lugar da palavra ou errou: vai para a caixa 1. */
export function addCard(word) {
  return tx(() => {
    const w = upsertWord(word);
    if (!w) return null;
    run("UPDATE words SET box = 1, last_review_at = datetime('now') WHERE id = ?", w.id);
    logEvent(w.id, 'card');
    return w.it;
  });
}

export function reviewWord(it, ok) {
  return tx(() => {
    const w = one('SELECT * FROM words WHERE it = ?', normWord(it));
    if (!w) throw new Error(`palavra não encontrada: ${it}`);
    const box = ok ? Math.min((w.box ?? 1) + 1, 5) : 1;
    run("UPDATE words SET box = ?, last_review_at = datetime('now') WHERE id = ?", box, w.id);
    logEvent(w.id, ok ? 'review_ok' : 'review_fail');
    return { it: w.it, box };
  });
}

/** Revisões feitas no aparelho (online ou offline): [{ client_id, word_id, ok, at }]. Reenviar é seguro. */
export function syncReviews(items) {
  const out = { gravadas: 0, repetidas: 0, ignoradas: 0 };
  for (const r of Array.isArray(items) ? items : []) {
    const w = one('SELECT * FROM words WHERE id = ?', Number(r?.word_id) || 0);
    if (!w || !clean(r.client_id)) { out.ignoradas++; continue; } // palavra excluída nesse meio-tempo
    if (one('SELECT 1 FROM events WHERE client_id = ?', clean(r.client_id))) { out.repetidas++; continue; }
    const ms = Math.min(Date.parse(r.at) || Date.now(), Date.now());
    const at = new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
    tx(() => {
      run('INSERT INTO events (word_id, lesson_id, kind, at, client_id) VALUES (?, ?, ?, ?, ?)',
        w.id, currentLesson()?.id ?? null, r.ok ? 'review_ok' : 'review_fail', at, clean(r.client_id));
      // se a palavra foi revista depois disso em outro lugar, vale o resultado mais recente
      if (w.last_review_at && w.last_review_at > at) return;
      run('UPDATE words SET box = ?, last_review_at = ? WHERE id = ?', r.ok ? Math.min((w.box ?? 1) + 1, 5) : 1, at, w.id);
    });
    out.gravadas++;
  }
  return out;
}

export function updateWord(id, fields) {
  const allowed = ['it', 'pt', 'example', 'box', 'counted'];
  const before = one('SELECT * FROM words WHERE id = ?', id);
  if (!before) throw fail(404, 'palavra não encontrada');
  const keys = Object.keys(fields).filter((k) => allowed.includes(k));
  if (!keys.length) return before;
  if (keys.includes('it')) {
    const it = normWord(fields.it);
    if (!it) throw fail(400, 'a palavra em italiano não pode ficar vazia');
    if (one('SELECT 1 FROM words WHERE it = ? AND id <> ?', it, id)) throw fail(409, `“${it}” já está no vocabulário`);
    run('UPDATE words SET freq = ? WHERE id = ?', entradaDe(it)?.n ?? null, id);
  }
  if (keys.includes('example') && clean(fields.example) !== clean(before.example)) {
    run('UPDATE words SET form = NULL, example_pt = NULL WHERE id = ?', id); // eram do exemplo antigo
  }
  const vals = keys.map((k) => (k === 'it' ? normWord(fields[k]) : fields[k] === '' ? null : fields[k]));
  run(`UPDATE words SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...vals, id);
  return one('SELECT * FROM words WHERE id = ?', id);
}

export const deleteWord = (id) => run('DELETE FROM words WHERE id = ?', id);

export function listWords({ q = '', filter = 'all' } = {}) {
  const where = [];
  const p = [];
  if (q) { where.push('(it LIKE ? OR pt LIKE ?)'); p.push(`%${q}%`, `%${q}%`); }
  if (filter === 'counted') where.push('counted = 1');
  if (filter === 'cards') where.push('box IS NOT NULL AND box < 5');
  if (filter === 'learned') where.push('box = 5');
  return all(`SELECT * FROM words ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
              ORDER BY COALESCE(counted_at, created_at) DESC, id DESC`, ...p)
    .map((w) => ({ ...w, due: isDue(w) }));
}

/** Dia local (AAAA-MM-DD) em que o cartão vence. Conta dias do calendário, não blocos de 24 h. */
function dueDay(w) {
  if (!w.last_review_at) return localDay(new Date());
  const d = new Date(w.last_review_at.replace(' ', 'T') + 'Z');
  d.setDate(d.getDate() + BOX_DAYS[w.box]);
  return localDay(d);
}
const isDue = (w) => w.box != null && w.box < 5 && dueDay(w) <= localDay(new Date());

const activeCards = () => all('SELECT * FROM words WHERE box IS NOT NULL AND box < 5 ORDER BY box, last_review_at');
export const dueCards = (limit = 20) => activeCards().filter(isDue).slice(0, limit);

/** Frase usada nos treinos: a do tutor (já corrigida, com a forma marcada) ou a da lista das 500. */
function trainingSentence(w) {
  if (w.example && w.form) return { frase: w.example, forma: w.form, frase_pt: w.example_pt };
  const e = entradaDe(w.it);
  if (e?.it === w.it) return { frase: e.frase, forma: e.forma, frase_pt: e.frase_pt };
  return w.example ? { frase: w.example, forma: w.it, frase_pt: null } : null;
}

/** Todos os cartões ativos com a data de vencimento: o aparelho guarda isto para revisar offline. */
export const reviewDeck = () => ({
  dias: BOX_DAYS,
  cards: activeCards().map((w) => ({
    id: w.id, it: w.it, pt: w.pt ?? entradaDe(w.it)?.pt ?? null, example: w.example, box: w.box,
    vence: dueDay(w), treino: trainingSentence(w),
  })),
});

// ---------- lista das 500 ----------
/** Cada palavra da lista com a situação do aluno: ativa (já usou), cartao (em revisão) ou falta. */
export function wordMap() {
  const mine = new Map();
  for (const w of all('SELECT * FROM words WHERE freq IS NOT NULL')) {
    const m = mine.get(w.freq) ?? { ativa: false, box: null, usos: 0 };
    mine.set(w.freq, { ativa: m.ativa || !!w.counted, box: m.box ?? w.box, usos: m.usos + w.uses });
  }
  return PAROLE.map((e) => {
    const m = mine.get(e.n);
    return { n: e.n, it: e.it, pt: e.pt, cat: e.cat, frase: e.frase, forma: e.forma, frase_pt: e.frase_pt,
      situacao: m?.ativa ? 'ativa' : m?.box ? 'cartao' : 'falta', box: m?.box ?? null, usos: m?.usos ?? 0 };
  });
}

// ---------- ajustes (auto-melhora) ----------
export const listAdjustments = () => all('SELECT * FROM adjustments ORDER BY id');
export function addAdjustment(text) {
  if (!clean(text)) return;
  run('INSERT INTO adjustments (text) VALUES (?)', clean(text));
  const extra = one('SELECT COUNT(*) n FROM adjustments').n - MAX_ADJUSTMENTS;
  if (extra > 0) run('DELETE FROM adjustments WHERE id IN (SELECT id FROM adjustments ORDER BY id LIMIT ?)', extra);
}
export function removeAdjustment(idOrText) {
  if (/^\d+$/.test(String(idOrText))) run('DELETE FROM adjustments WHERE id = ?', Number(idOrText));
  else run('DELETE FROM adjustments WHERE text = ?', clean(idOrText));
}

// ---------- caderno de erros ----------
const DOMINADO = 3;
const semPontuacao = (s) => clean(s).toLowerCase().replace(/[’‘`]/g, "'").replace(/[^\p{L}' ]/gu, '').replace(/\s+/g, ' ').trim();
export function addMistake({ errado, certo, tipo, frase, lessonId = null }) {
  const e = clean(errado).slice(0, 200);
  const c = clean(certo).slice(0, 200);
  if (!e || !c || semPontuacao(e) === semPontuacao(c)) return false; // só maiúscula ou pontuação não é erro
  run(`INSERT INTO mistakes (errado, certo, tipo, frase, lesson_id) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(errado, certo) DO UPDATE SET vezes = vezes + 1, acertos = 0, last_at = datetime('now'),
         tipo = COALESCE(excluded.tipo, tipo), frase = COALESCE(excluded.frase, frase), lesson_id = excluded.lesson_id`,
    e, c, clean(tipo).toLowerCase() || null, clean(frase) || null, lessonId);
  return true;
}
export const listMistakes = () => all(`SELECT *, acertos >= ${DOMINADO} AS dominado FROM mistakes ORDER BY dominado, vezes DESC, last_at DESC`);
export function answerMistake(id, ok) {
  const r = run('UPDATE mistakes SET acertos = CASE WHEN ? THEN acertos + 1 ELSE 0 END WHERE id = ?', ok ? 1 : 0, id);
  if (!r.changes) throw fail(404, 'erro não encontrado');
}
export const deleteMistake = (id) => run('DELETE FROM mistakes WHERE id = ?', id);

// ---------- mini-histórias ----------
export const listStories = () => all('SELECT id, titulo, acertos, created_at FROM stories ORDER BY id DESC');
export function getStory(id) {
  const h = one('SELECT * FROM stories WHERE id = ?', id);
  if (!h) throw fail(404, 'história não encontrada');
  const { conteudo, ...resto } = h;
  return { ...resto, ...JSON.parse(conteudo) };
}
export function addStory({ titulo, ...conteudo }) {
  return getStory(run('INSERT INTO stories (titulo, conteudo) VALUES (?, ?)', titulo, JSON.stringify(conteudo)).lastInsertRowid);
}
export const answerStory = (id, acertos) => run('UPDATE stories SET acertos = ? WHERE id = ?', acertos, id);
export const deleteStory = (id) => run('DELETE FROM stories WHERE id = ?', id);

// ---------- meta diária ----------
const META_PADRAO = { novas: 5, cartoes: 10 };
export const dailyGoals = () => Object.fromEntries(Object.entries(META_PADRAO).map(([k, v]) => [k, Number(getSetting(`meta_${k}`, v))]));
export function setDailyGoals(metas) {
  for (const k of Object.keys(META_PADRAO)) {
    const n = Number(metas?.[k]);
    if (metas?.[k] !== undefined && Number.isInteger(n) && n >= 0 && n <= 100) setSetting(`meta_${k}`, n);
  }
}

// ---------- mensagens ----------
export function addMessage(lessonId, role, content, meta = null) {
  run('INSERT INTO messages (lesson_id, role, content, meta) VALUES (?, ?, ?, ?)',
    lessonId, role, content, meta ? JSON.stringify(meta) : null);
}
export const lessonMessages = (lessonId) =>
  all('SELECT * FROM messages WHERE lesson_id = ? ORDER BY id', lessonId)
    .map((m) => ({ ...m, meta: m.meta ? JSON.parse(m.meta) : null }));

// ---------- estatísticas ----------
export function stats() {
  const total = one('SELECT COUNT(DISTINCT freq) n FROM words WHERE counted = 1').n; // só a lista das 500
  const extras = one('SELECT COUNT(*) n FROM words WHERE counted = 1 AND freq IS NULL').n;
  const today = one(`SELECT COUNT(*) n FROM (SELECT MIN(counted_at) AS at FROM words WHERE counted = 1 AND freq IS NOT NULL GROUP BY freq)
                     WHERE date(at, 'localtime') = date('now', 'localtime')`).n;
  const revistos = one(`SELECT COUNT(DISTINCT word_id) n FROM events WHERE kind IN ('review_ok', 'review_fail')
                        AND date(at, 'localtime') = date('now', 'localtime')`).n;
  const due = dueCards(9999).length;
  const metas = dailyGoals();
  const boxes = Object.fromEntries([1, 2, 3, 4, 5].map((b) => [b, one('SELECT COUNT(*) n FROM words WHERE box = ?', b).n]));
  const perDay = all(`SELECT date(at, 'localtime') AS day,
        SUM(kind = 'new') AS novas, SUM(kind = 'use') AS usos,
        SUM(kind IN ('review_ok','review_fail')) AS revisoes
      FROM events WHERE at >= datetime('now', '-60 days') GROUP BY day ORDER BY day`);
  const days = new Set(all("SELECT DISTINCT date(at, 'localtime') d FROM events").map((r) => r.d));
  let streak = 0;
  const d = new Date();
  if (!days.has(localDay(d))) d.setDate(d.getDate() - 1); // sem estudo hoje ainda não quebra a sequência
  while (days.has(localDay(d))) { streak++; d.setDate(d.getDate() - 1); }
  return {
    total, extras, goal: GOAL, today, streak, boxes,
    due,
    // a meta de cartões não passa do que há para revisar
    dia: { novas: { feito: today, meta: metas.novas }, cartoes: { feito: revistos, meta: Math.min(metas.cartoes, revistos + due) } },
    lessons: one('SELECT COUNT(*) n FROM lessons').n,
    current: currentLesson(),
    perDay,
  };
}
const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Tudo o que o tutor precisa saber, sem depender do contexto do chat. */
export function tutorState() {
  const s = stats();
  const faltam = wordMap().filter((e) => e.situacao === 'falta').slice(0, 15);
  return {
    aula: s.current?.id ?? (s.lessons + 1),
    tema: s.current?.topic ?? null,
    total: s.total,
    meta: GOAL,
    ajustes: listAdjustments().map((a) => a.text),
    revisar: dueCards(8).map((w) => ({ it: w.it, pt: w.pt, caixa: w.box })),
    caixas_1_2: all('SELECT it FROM words WHERE box IN (1, 2) ORDER BY last_review_at DESC LIMIT 20').map((r) => r.it),
    missao: missionOf(s.current),
    erros: listMistakes().filter((m) => !m.dominado).slice(0, 6).map((m) => `${m.errado} → ${m.certo}`),
    faltam: faltam.map((e) => `${e.it} (${e.pt})`),
    conhecidas: all('SELECT it FROM words WHERE counted = 1 ORDER BY last_used_at DESC LIMIT 600').map((r) => r.it),
  };
}

// ---------- importar bloco SALVAR da skill antiga ----------
export function importSalvar(text) {
  const out = { palavras: 0, ajustes: 0 };
  const caixas = text.match(/caixas:\s*(.+)/i)?.[1] ?? '';
  for (const m of caixas.matchAll(/([^\s,(]+(?:\s[^\s,(]+)*)\s*\(c(\d)(?:\s*,\s*a\d+)?\)/g)) {
    const w = upsertWord({ it: m[1] });
    if (!w) continue;
    run("UPDATE words SET box = ?, counted = 1, counted_at = COALESCE(counted_at, datetime('now')), last_review_at = datetime('now', '-30 days') WHERE id = ?",
      Number(m[2]), w.id);
    out.palavras++;
  }
  const ajustes = text.match(/ajustes:\s*(.+)/i)?.[1];
  if (ajustes) for (const a of ajustes.split(';')) { if (clean(a)) { addAdjustment(a); out.ajustes++; } }
  return out;
}
