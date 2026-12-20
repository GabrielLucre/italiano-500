#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// CLI para usar o mesmo banco numa sessão do Claude Code no terminal (ver SKILL.md).
import * as store from './src/db.js';

const [cmd, ...args] = process.argv.slice(2);
const print = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2));

// "mangiare=comer" ou "mangiare"
const parseWord = (s) => { const [it, pt] = s.split('='); return { it, pt }; };
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };

const commands = {
  estado: () => print(store.tutorState()),
  aula: () => { const l = store.startLesson(args.join(' ') || null); print({ aula: l.id, ...store.tutorState() }); },
  usar: () => {
    const frase = flag('frase');
    const novas = [];
    for (const a of args) if (store.useWord({ ...parseWord(a), example: frase })) novas.push(parseWord(a).it);
    const { total, goal } = store.stats();
    print(`📊 ${total}/${goal}${novas.length ? ` (+${novas.length}: ${novas.join(', ')})` : ''}`);
  },
  card: () => {
    const frase = flag('frase');
    for (const a of args) store.addCard({ ...parseWord(a), example: frase });
    print(`🗂️  caixa 1: ${args.map((a) => parseWord(a).it).join(', ')}`);
  },
  revisar: () => print(store.reviewWord(args[0], /^(ok|1|sim|acertou)$/i.test(args[1] || ''))),
  ajuste: () => {
    const [sub, ...rest] = args;
    if (sub === 'add') store.addAdjustment(rest.join(' '));
    else if (sub === 'rm') store.removeAdjustment(rest.join(' '));
    print(store.listAdjustments());
  },
  tema: () => { store.setLessonTopic(args.join(' ')); print('ok'); },
  fim: () => print(store.endLesson() ?? 'nenhuma aula aberta'),
  palavras: () => print(store.listWords({ q: args[0] || '' }).map((w) => `${w.it}${w.pt ? ` = ${w.pt}` : ''}${w.box ? ` [c${w.box}]` : ''}`).join('\n')),
  importar: async () => {
    let text = args.join(' ');
    if (!text) for await (const c of process.stdin) text += c;
    print(store.importSalvar(text));
  },
};

if (!commands[cmd]) {
  print(`uso: node cli.js <comando>
  estado                          estado atual (aula, total, revisões, ajustes, palavras conhecidas)
  aula [tema]                     abre a aula (ou devolve a aberta)
  usar w1=pt w2 ... [--frase ..]  aluno usou palavras corretamente (conta no 500)
  card w=pt ... [--frase ..]      palavra vai para a caixa 1 (flashcard)
  revisar <palavra> ok|erro       resultado de uma revisão
  ajuste add|rm|ls <texto|id>     ajustes de auto-melhora
  tema <texto>                    tema da aula atual
  fim                             encerra a aula e mostra o resumo
  palavras [busca]                lista o vocabulário
  importar "<bloco SALVAR>"       migra um bloco SALVAR antigo`);
  process.exit(cmd ? 1 : 0);
}
await commands[cmd]();
