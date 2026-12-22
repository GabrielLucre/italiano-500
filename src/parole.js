// A lista das 500: palavras do dia a dia, na ordem de frequência de um corpus de legendas italianas
// (FrequencyWords/OpenSubtitles 2018, CC BY-SA 4.0). Seleção, traduções e frases são próprias.
import { readFileSync } from 'node:fs';

/** { n, it, pt, cat, alias?, frase, forma, frase_pt } — no JSON a forma vem marcada: "Io *sono* brasiliano." */
export const PAROLE = JSON.parse(readFileSync(new URL('./parole.json', import.meta.url), 'utf8'))
  .map((e) => ({ ...e, forma: e.frase.match(/\*(.+?)\*/)[1], frase: e.frase.replaceAll('*', '') }));

const index = new Map();
for (const e of PAROLE) for (const k of e.alias ?? []) index.set(k, e);
for (const e of PAROLE) index.set(e.it, e); // a forma principal ganha de qualquer variante

/** Entrada da lista para uma palavra já normalizada. Verbo reflexivo vale pelo verbo base (chiamarsi → chiamare). */
export const entradaDe = (it) => index.get(it) ?? (/[aei]rsi$/.test(it) ? index.get(it.replace(/si$/, 'e')) : undefined);
