// Regras dos treinos, sem DOM: também é importado pelos testes.
export const MODOS = {
  cartao: 'Cartão', lacuna: 'Lacuna', ditado: 'Ditado', montar: 'Montar frase',
};

const quote = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRe = (w) => new RegExp(`(?<!\\p{L})${quote(w)}(?!\\p{L})`, 'iu');

/** Frase com a palavra trocada por lacuna, ou null se ela não aparece inteira na frase. */
export function lacuna(treino) {
  if (!treino?.frase || !treino.forma) return null;
  const m = treino.frase.match(wordRe(treino.forma));
  if (!m) return null;
  return { antes: treino.frase.slice(0, m.index), depois: treino.frase.slice(m.index + m[0].length), resposta: m[0] };
}

const palavras = (frase) => frase.replace(/[.!?…]+$/, '').split(/\s+/).filter(Boolean);
/** Palavras da frase embaralhadas (nunca já na ordem certa). */
export function fichas(frase, rnd = Math.random) {
  const certa = palavras(frase);
  const f = [...certa];
  for (let t = 0; t < 10; t++) {
    for (let i = f.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [f[i], f[j]] = [f[j], f[i]]; }
    if (f.join(' ') !== certa.join(' ')) return f;
  }
  return f.reverse();
}

export function modosPossiveis(card, temVoz) {
  const modos = [];
  if (card.pt) modos.push('cartao');
  if (lacuna(card.treino) && (card.treino.frase_pt || card.pt)) modos.push('lacuna');
  if (temVoz) modos.push('ditado');
  const n = card.treino?.frase ? palavras(card.treino.frase).length : 0;
  if (n >= 3 && n <= 10 && (card.treino.frase_pt || temVoz)) modos.push('montar');
  return modos.length ? modos : ['cartao'];
}
/** No misto, alterna os modos ao longo da fila; num modo fixo, cai no cartão quando ele não dá. */
export function escolherModo(card, i, preferido, temVoz) {
  const p = modosPossiveis(card, temVoz);
  if (preferido !== 'misto') return p.includes(preferido) ? preferido : p[0];
  return p[(i + card.box - 1) % p.length];
}

const base = (s) => s.toLowerCase().replace(/[’‘`]/g, "'").replace(/[^\p{L}' ]/gu, ' ').replace(/\s+/g, ' ').trim();
const semAcento = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/'(?= |$)/g, '');
const semArtigo = (s) => s.replace(/^(?:(?:il|lo|la|i|gli|le|un|uno|una) |l'|un')(?=\p{L})/u, '');

/** 'certo', 'acento' (certo, mas com acento diferente) ou 'errado'. */
export function corrigir(resposta, certa) {
  const r = base(resposta), c = base(certa);
  if (!r) return 'errado';
  if (r === c || semArtigo(r) === c) return 'certo';
  if (semAcento(r) === semAcento(c) || semAcento(semArtigo(r)) === semAcento(c)) return 'acento';
  return 'errado';
}
