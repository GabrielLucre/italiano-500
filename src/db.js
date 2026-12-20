// Banco de dados (SQLite nativo do Node) e todas as regras de progresso.
// Server e CLI usam só este módulo: o banco é a única fonte da verdade.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DB_PATH = process.env.ITALIANO_DB || join(ROOT, 'data', 'italiano.db');
mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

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
const normWord = (s) => clean(s).toLowerCase().replace(/[.,!?;:"“”«»]+/g, '').replace(/\s+/g, ' ');

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ---------- aulas ----------
export function currentLesson() {
  return one('SELECT * FROM lessons WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1') ?? null;
}

export function startLesson(topic = null) {
  const open = currentLesson();
  if (open) return open;
  const { lastInsertRowid } = run('INSERT INTO lessons (topic) VALUES (?)', clean(topic) || null);
  return one('SELECT * FROM lessons WHERE id = ?', lastInsertRowid);
}

export function endLesson() {
  const l = currentLesson();
  if (!l) return null;
  run("UPDATE lessons SET ended_at = datetime('now') WHERE id = ?", l.id);
  return lessonSummary(l.id);
}

export function lessonSummary(id) {
  const l = one('SELECT * FROM lessons WHERE id = ?', id);
  if (!l) return null;
  const novas = all(`SELECT w.it, w.pt FROM events e JOIN words w ON w.id = e.word_id
                     WHERE e.lesson_id = ? AND e.kind = 'new' ORDER BY e.id`, id);
  const cards = all(`SELECT DISTINCT w.it, w.pt FROM events e JOIN words w ON w.id = e.word_id
                     WHERE e.lesson_id = ? AND e.kind = 'card'`, id);
  const msgs = one("SELECT COUNT(*) n FROM messages WHERE lesson_id = ? AND role = 'user'", id).n;
  return { ...l, novas, cards, mensagens: msgs };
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
function upsertWord(it, pt, example) {
  const key = normWord(it);
  if (!key) return null;
  let w = one('SELECT * FROM words WHERE it = ?', key);
  if (!w) {
    const lesson = currentLesson();
    const { lastInsertRowid } = run('INSERT INTO words (it, pt, example, first_lesson) VALUES (?, ?, ?, ?)',
      key, clean(pt) || null, clean(example) || null, lesson?.id ?? null);
    w = one('SELECT * FROM words WHERE id = ?', lastInsertRowid);
  } else {
    if (clean(pt) && !w.pt) run('UPDATE words SET pt = ? WHERE id = ?', clean(pt), w.id);
    if (clean(example)) run('UPDATE words SET example = ? WHERE id = ?', clean(example), w.id);
  }
  return one('SELECT * FROM words WHERE id = ?', w.id);
}

const logEvent = (wordId, kind) => run('INSERT INTO events (word_id, lesson_id, kind) VALUES (?, ?, ?)',
  wordId, currentLesson()?.id ?? null, kind);

/** O aluno usou a palavra corretamente numa frase dele. Retorna true se ela é nova no contador. */
export function useWord({ it, pt, example }) {
  return tx(() => {
    const w = upsertWord(it, pt, example);
    if (!w) return false;
    const isNew = !w.counted;
    run(`UPDATE words SET uses = uses + 1, last_used_at = datetime('now'),
           counted = 1, counted_at = COALESCE(counted_at, datetime('now')) WHERE id = ?`, w.id);
    logEvent(w.id, isNew ? 'new' : 'use');
    return isNew;
  });
}

/** O aluno usou português no lugar da palavra ou errou: vai para a caixa 1. */
export function addCard({ it, pt, example }) {
  return tx(() => {
    const w = upsertWord(it, pt, example);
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

export function updateWord(id, fields) {
  const allowed = ['it', 'pt', 'example', 'box', 'counted'];
  const keys = Object.keys(fields).filter((k) => allowed.includes(k));
  if (!keys.length) return one('SELECT * FROM words WHERE id = ?', id);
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

function isDue(w) {
  if (w.box == null || w.box >= 5) return false;
  if (!w.last_review_at) return true;
  const days = (Date.now() - Date.parse(w.last_review_at + 'Z')) / 864e5;
  return days >= BOX_DAYS[w.box] - 0.05;
}

export function dueCards(limit = 20) {
  return all('SELECT * FROM words WHERE box IS NOT NULL AND box < 5 ORDER BY box, last_review_at')
    .filter(isDue).slice(0, limit);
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

// ---------- mensagens ----------
export function addMessage(role, content, meta = null) {
  const l = startLesson();
  run('INSERT INTO messages (lesson_id, role, content, meta) VALUES (?, ?, ?, ?)',
    l.id, role, content, meta ? JSON.stringify(meta) : null);
}
export const lessonMessages = (lessonId) =>
  all('SELECT * FROM messages WHERE lesson_id = ? ORDER BY id', lessonId)
    .map((m) => ({ ...m, meta: m.meta ? JSON.parse(m.meta) : null }));

// ---------- estatísticas ----------
export function stats() {
  const total = one('SELECT COUNT(*) n FROM words WHERE counted = 1').n;
  const today = one("SELECT COUNT(*) n FROM events WHERE kind = 'new' AND date(at, 'localtime') = date('now', 'localtime')").n;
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
    total, goal: GOAL, today, streak, boxes,
    due: dueCards(999).length,
    lessons: one('SELECT COUNT(*) n FROM lessons').n,
    current: currentLesson(),
    perDay,
  };
}
const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Tudo o que o tutor precisa saber, sem depender do contexto do chat. */
export function tutorState() {
  const s = stats();
  return {
    aula: s.current?.id ?? (s.lessons + 1),
    tema: s.current?.topic ?? null,
    total: s.total,
    meta: GOAL,
    ajustes: listAdjustments().map((a) => a.text),
    revisar: dueCards(8).map((w) => ({ it: w.it, pt: w.pt, caixa: w.box })),
    caixas_1_2: all('SELECT it FROM words WHERE box IN (1, 2) ORDER BY last_review_at DESC LIMIT 20').map((r) => r.it),
    conhecidas: all('SELECT it FROM words WHERE counted = 1 ORDER BY last_used_at DESC LIMIT 300').map((r) => r.it),
  };
}

// ---------- importar bloco SALVAR da skill antiga ----------
export function importSalvar(text) {
  const out = { palavras: 0, ajustes: 0 };
  const caixas = text.match(/caixas:\s*(.+)/i)?.[1] ?? '';
  for (const m of caixas.matchAll(/([^\s,(]+(?:\s[^\s,(]+)*)\s*\(c(\d)(?:\s*,\s*a\d+)?\)/g)) {
    const w = upsertWord(m[1]);
    if (!w) continue;
    run("UPDATE words SET box = ?, counted = 1, counted_at = COALESCE(counted_at, datetime('now')), last_review_at = datetime('now', '-30 days') WHERE id = ?",
      Number(m[2]), w.id);
    out.palavras++;
  }
  const ajustes = text.match(/ajustes:\s*(.+)/i)?.[1];
  if (ajustes) for (const a of ajustes.split(';')) { if (clean(a)) { addAdjustment(a); out.ajustes++; } }
  return out;
}
