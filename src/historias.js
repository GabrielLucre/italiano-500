// Mini-histórias: texto curto quase só com palavras que o aluno já conhece, mais 2 ou 3 novas, e perguntas.
import * as store from './db.js';
import { completar } from './tutor.js';

const SYSTEM = `Você escreve mini-histórias em italiano para um brasileiro que está começando.
Responda SOMENTE com um objeto JSON válido, sem texto antes ou depois:
{"titulo":"...","frases":[{"it":"...","pt":"..."}],"novas":[{"palavra":"forma exata como aparece na história","base":"forma de dicionário","pt":"tradução"}],"perguntas":[{"pergunta":"...","opcoes":["...","...","..."],"certa":0}]}
- A história tem começo, um pequeno problema e um fim com graça. Nada de lista de frases soltas.
- frases: uma frase italiana por item, com a tradução em português. Respeite o número e o tamanho pedidos.
- Use as palavras de "conhecidas" e, quando faltar, só palavras muito frequentes.
- novas: exatamente 3 verbos, substantivos, adjetivos ou advérbios (nunca artigo, preposição ou pronome), escolhidas de "faltam" sempre que couberem na história. Cada uma aparece pelo menos uma vez.
- perguntas: 3, em italiano simples, sobre o que acontece. 3 opções curtas cada; "certa" é o índice (0 a 2). Varie a posição da certa.`;

const texto = (x, max) => (typeof x === 'string' && x.trim() && x.length <= max ? x.trim() : null);
/** Confere a resposta do modelo; lança erro se não der para usar. */
export function lerHistoria(raw) {
  let h;
  try { h = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)); } catch { throw new Error('a história veio em formato inválido: tente de novo'); }
  const lista = (x) => (Array.isArray(x) ? x : []);
  const frases = lista(h.frases).map((f) => ({ it: texto(f?.it, 400), pt: texto(f?.pt, 400) })).filter((f) => f.it && f.pt);
  const tudo = frases.map((f) => f.it.toLowerCase()).join(' ');
  const novas = lista(h.novas).map((n) => ({ palavra: texto(n?.palavra, 60), base: texto(n?.base, 60), pt: texto(n?.pt, 100) }))
    .filter((n) => n.palavra && n.base && n.pt && tudo.includes(n.palavra.toLowerCase()));
  const perguntas = lista(h.perguntas).map((p) => ({ pergunta: texto(p?.pergunta, 300), opcoes: lista(p?.opcoes).map((o) => texto(o, 200)), certa: p?.certa }))
    .filter((p) => p.pergunta && p.opcoes.length >= 2 && p.opcoes.every(Boolean) && Number.isInteger(p.certa) && p.certa >= 0 && p.certa < p.opcoes.length);
  if (!texto(h.titulo, 200) || frases.length < 3 || !perguntas.length) throw new Error('a história veio incompleta: tente de novo');
  return { titulo: h.titulo.trim(), frases, novas, perguntas };
}

export async function criarHistoria(tema) {
  const { total, conhecidas } = store.tutorState();
  // artigos e preposições aparecem de qualquer jeito: palavra nova de história é a que tem significado
  const faltam = store.wordMap().filter((e) => e.situacao === 'falta' && !['gram', 'num'].includes(e.cat)).slice(0, 25).map((e) => `${e.it} (${e.pt})`);
  const nivel = total < 100 ? '6 frases de até 8 palavras, só no presente' : total < 250 ? '8 frases de até 11 palavras, com um pouco de passado' : '11 frases de até 14 palavras';
  const { raw } = await completar(SYSTEM, `${nivel}.
Tema: ${tema || 'livre, do dia a dia, diferente dos títulos anteriores'}
Títulos anteriores: ${JSON.stringify(store.listStories().slice(0, 10).map((h) => h.titulo))}
conhecidas: ${conhecidas.slice(0, 300).join(', ') || '(ainda nenhuma)'}
faltam: ${faltam.join(', ')}`);
  return store.addStory(lerHistoria(raw));
}
