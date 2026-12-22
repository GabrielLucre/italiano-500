import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const path = join(mkdtempSync(join(tmpdir(), 'it500-')), 't.db');
// banco criado pela versão 1, com progresso
const old = new DatabaseSync(path);
old.exec(`CREATE TABLE words (id INTEGER PRIMARY KEY, it TEXT NOT NULL UNIQUE COLLATE NOCASE, pt TEXT, example TEXT,
  counted INTEGER NOT NULL DEFAULT 0, uses INTEGER NOT NULL DEFAULT 0, first_lesson INTEGER, counted_at TEXT, last_used_at TEXT,
  box INTEGER, last_review_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
  INSERT INTO words (it, counted) VALUES ('casa', 1), ('zanzara', 1);`);
old.close();
process.env.ITALIANO_DB = path;
const store = await import('../src/db.js');
const { PAROLE, entradaDe } = await import('../src/parole.js');
const word = (it) => store.db.prepare('SELECT * FROM words WHERE it = ?').get(it);

test('lista: 500 palavras completas, sem repetição, com a forma na frase', () => {
  assert.equal(PAROLE.length, 500);
  assert.equal(new Set(PAROLE.map((e) => e.it)).size, 500);
  PAROLE.forEach((e, i) => { assert.equal(e.n, i + 1); assert.ok(e.pt && e.frase_pt && e.frase.includes(e.forma), e.it); });
  assert.equal(entradaDe('chiamarsi').it, 'chiamare');
  assert.equal(entradaDe('la').it, 'il');
});

test('banco antigo é migrado e só palavras da lista contam', () => {
  const s = store.stats();
  assert.equal(s.total, 1);
  assert.equal(s.extras, 1);
});

test('useWord: conta uma vez por palavra da lista', () => {
  assert.deepEqual(store.useWord({ it: 'il' }), { nova: true, essencial: true });
  assert.deepEqual(store.useWord({ it: 'la' }), { nova: true, essencial: false });
  assert.deepEqual(store.useWord({ it: 'il' }), { nova: false, essencial: false });
  assert.deepEqual(store.useWord({ it: 'zaino' }), { nova: true, essencial: false });
  assert.equal(store.stats().total, 2);
  assert.equal(store.stats().today, 1);
});

test('apóstrofo curvo não cria palavra duplicada', () => {
  store.addCard({ it: 'po’' });
  store.addCard({ it: "po'" });
  assert.equal(store.listWords({ q: 'po' }).filter((w) => w.it === "po'").length, 1);
});

test('mapa: ativa, cartão e falta', () => {
  store.addCard({ it: 'gatto' });
  const m = Object.fromEntries(store.wordMap().map((e) => [e.it, e.situacao]));
  assert.deepEqual([m.casa, m.gatto, m.cane], ['ativa', 'cartao', 'falta']);
  const { faltam } = store.tutorState();
  assert.equal(faltam.length, 15);
  assert.ok(!faltam.some((f) => f.startsWith('il ')));
});

test('vencimento conta dias do calendário', () => {
  store.addCard({ it: 'treno' });
  const { id } = word('treno');
  const at = new Date(); at.setDate(at.getDate() - 2); at.setHours(23, 30, 0, 0); // menos de 48 h atrás
  store.db.prepare('UPDATE words SET box = 2, last_review_at = ? WHERE id = ?').run(at.toISOString().slice(0, 19).replace('T', ' '), id);
  assert.ok(store.dueCards(99).some((w) => w.it === 'treno'));
});

test('sincronização: idempotente e o mais recente vence', () => {
  store.addCard({ it: 'pane' });
  const { id } = word('pane');
  store.db.prepare("UPDATE words SET last_review_at = '2026-01-01 10:00:00' WHERE id = ?").run(id);
  const r = { client_id: 'a1', word_id: id, ok: true, at: '2026-01-02T10:00:00Z' };
  assert.equal(store.syncReviews([r]).gravadas, 1);
  assert.equal(store.syncReviews([r]).repetidas, 1);
  assert.equal(word('pane').box, 2);
  store.syncReviews([{ client_id: 'a2', word_id: id, ok: false, at: '2025-12-01T10:00:00Z' }]);
  assert.equal(word('pane').box, 2);
  assert.equal(store.syncReviews([{ client_id: 'a3', word_id: 99999, ok: true }]).ignoradas, 1);
  store.syncReviews([{ client_id: 'a4', word_id: id, ok: true, at: '2999-01-01T00:00:00Z' }]);
  assert.ok(word('pane').last_review_at < '2999');
});

test('edição: duplicada dá 409 e trocar o exemplo limpa forma e tradução', () => {
  store.addCard({ it: 'bere', example: 'Bevo acqua.', form: 'bevo', example_pt: 'Bebo água.' });
  const { id } = word('bere');
  assert.throws(() => store.updateWord(id, { it: 'casa' }), { status: 409 });
  store.updateWord(id, { example: 'Bevo acqua.', pt: 'beber' });
  assert.equal(word('bere').form, 'bevo');
  store.updateWord(id, { example: 'Voglio bere.' });
  assert.equal(word('bere').form, null);
});

test('caderno de erros: repete, domina com 3 acertos e reabre se errar de novo', () => {
  const erro = { errado: 'io gostare', certo: 'mi piace', tipo: 'Verbo', frase: 'Mi piace la pizza.' };
  assert.equal(store.addMistake(erro), true);
  assert.equal(store.addMistake({ errado: 'Ciao!', certo: 'ciao' }), false); // só pontuação
  store.addMistake({ ...erro, errado: 'Io gostare' });
  let [m] = store.listMistakes();
  assert.deepEqual([m.vezes, m.tipo, store.listMistakes().length], [2, 'verbo', 1]);
  assert.deepEqual(store.tutorState().erros, ['io gostare → mi piace']);
  for (let i = 0; i < 3; i++) store.answerMistake(m.id, true);
  assert.equal(store.listMistakes()[0].dominado, 1);
  assert.deepEqual(store.tutorState().erros, []);
  store.addMistake(erro);
  assert.equal(store.listMistakes()[0].dominado, 0);
  assert.throws(() => store.answerMistake(999, true), { status: 404 });
});

test('missão: marca cada objetivo uma vez e ignora números inválidos', () => {
  const l = store.startLesson(null, 'bar');
  assert.deepEqual(store.completeObjectives(l.id, [1, 1, 99, NaN, 0]), ['Cumprimentar e pedir uma bebida']);
  assert.deepEqual(store.completeObjectives(l.id, [1]), []);
  assert.deepEqual(store.tutorState().missao.objetivos.map((o) => o.feito), [true, false, false]);
  store.endLesson();
  assert.equal(store.missionOf(store.startLesson(null, 'inventada')), null);
});

test('meta diária: não pede mais cartões do que existem e valida valores', () => {
  store.setDailyGoals({ novas: 3, cartoes: 100 });
  store.setDailyGoals({ novas: -1, cartoes: 'x' });
  assert.deepEqual(store.dailyGoals(), { novas: 3, cartoes: 100 });
  const { dia, due } = store.stats();
  assert.equal(dia.cartoes.meta, dia.cartoes.feito + due);
});
