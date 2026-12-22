import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { corrigir, escolherModo, fichas, lacuna, modosPossiveis } from '../public/exercicios.js';

test('corrigir aceita artigo, maiúscula e pontuação, e avisa do acento', () => {
  assert.equal(corrigir('Il pane!', 'pane'), 'certo');
  assert.equal(corrigir("l’acqua", 'acqua'), 'certo');
  assert.equal(corrigir('perche', 'perché'), 'acento');
  assert.equal(corrigir("citta'", 'città'), 'acento');
  assert.equal(corrigir('pena', 'pane'), 'errado');
  assert.equal(corrigir('  ', 'pane'), 'errado');
  assert.equal(corrigir('il', 'il'), 'certo');
});

test('lacuna só troca a palavra inteira', () => {
  const l = lacuna({ frase: 'È una casa, è mia.', forma: 'è' });
  assert.deepEqual(l, { antes: '', depois: ' una casa, è mia.', resposta: 'È' });
  assert.equal(lacuna({ frase: 'La casale', forma: 'casa' }), null);
  assert.equal(lacuna({ frase: 'Mangio', forma: 'bere' }), null);
});

test('toda frase da lista serve para lacuna', () => {
  for (const e of JSON.parse(readFileSync(new URL('../src/parole.json', import.meta.url), 'utf8'))) {
    const forma = e.frase.match(/\*(.+?)\*/)[1];
    assert.ok(lacuna({ frase: e.frase.replaceAll('*', ''), forma }), e.it);
  }
});

test('fichas embaralha sem perder palavras nem entregar a ordem', () => {
  const f = fichas('Io bevo molta acqua.');
  assert.deepEqual([...f].sort(), ['Io', 'acqua', 'bevo', 'molta']);
  assert.notEqual(f.join(' '), 'Io bevo molta acqua');
});

test('modos dependem do que o cartão tem e da voz', () => {
  const card = { it: 'bere', pt: 'beber', box: 1, treino: { frase: 'Io bevo acqua.', forma: 'bevo', frase_pt: 'Eu bebo água.' } };
  assert.deepEqual(modosPossiveis(card, true), ['cartao', 'lacuna', 'ditado', 'montar']);
  assert.equal(escolherModo(card, 0, 'ditado', false), 'cartao');
  assert.deepEqual(modosPossiveis({ it: 'x', pt: null, box: 1, treino: null }, false), ['cartao']);
});
