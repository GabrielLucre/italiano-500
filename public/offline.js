// Revisão que funciona sem rede: os cartões ficam guardados no aparelho e as respostas esperam numa fila.
import { api, localDay } from './util.js';

const read = (k, fallback) => { try { return JSON.parse(localStorage[k]) ?? fallback; } catch { return fallback; } };
const write = (k, v) => { localStorage[k] = JSON.stringify(v); };

export const pendentes = () => read('fila', []).length;

let enviando = null;
/** Manda a fila para o banco. O servidor ignora repetidas, então reenviar é seguro. */
export function sincronizar() {
  enviando ??= (async () => {
    const reviews = read('fila', []);
    if (!reviews.length) return 0;
    await api('/api/review', { body: { reviews } });
    const ids = new Set(reviews.map((r) => r.client_id));
    write('fila', read('fila', []).filter((r) => !ids.has(r.client_id))); // respostas dadas durante o envio ficam
    return reviews.length;
  })().finally(() => { enviando = null; });
  return enviando;
}

/** Atualiza a cópia local. Sem rede, fica valendo a última. */
export async function baixarCartoes() {
  await sincronizar();
  const deck = await api('/api/review');
  // uma resposta dada enquanto baixava ainda não está no que o servidor mandou
  if (!pendentes()) write('baralho', deck);
}

export const cartoesDeHoje = () => {
  const hoje = localDay();
  return (read('baralho', { cards: [] }).cards).filter((c) => c.box < 5 && c.vence <= hoje).slice(0, 50);
};

const novoId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export function responder(card, ok) {
  write('fila', [...read('fila', []), { client_id: novoId(), word_id: card.id, ok, at: new Date().toISOString() }]);
  const deck = read('baralho', { dias: {}, cards: [] });
  const c = deck.cards.find((x) => x.id === card.id);
  if (c) {
    c.box = ok ? Math.min(c.box + 1, 5) : 1;
    const d = new Date();
    d.setDate(d.getDate() + (deck.dias[c.box] ?? 0));
    c.vence = localDay(d);
    write('baralho', deck);
  }
  return sincronizar().catch(() => {}); // sem rede: fica na fila
}
