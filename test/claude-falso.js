#!/usr/bin/env node
// Imita `claude -p --output-format stream-json`. O comportamento vem do texto do aluno.
const prompt = await new Promise((ok) => { let s = ''; process.stdin.on('data', (d) => (s += d)).on('end', () => ok(s)); });
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const delta = (text) => out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });
const resumed = process.argv.includes('--resume');

const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? 'padrao' : process.argv[i + 1]; };
out({ type: 'system', subtype: 'init', model: `${arg('--model')}/${arg('--effort')}` });

if (prompt.includes('FALHA') || process.env.CLAUDE_FALHA) { console.error('limite atingido'); process.exit(1); }
if (prompt.includes('SESSAO-PERDIDA') && resumed) { delta('lixo da tentativa'); process.exit(1); }
if (prompt.includes('LENTO')) await new Promise((r) => setTimeout(r, 400));

const db = prompt.includes('SEM-BLOCO') ? '' : `\n\n\`\`\`db\n${JSON.stringify({
  usadas: prompt.includes('[INICIAR AULA]') ? [] : [{ it: 'Mangiare', pt: 'comer' }, { it: 'zaino', pt: 'mochila' }],
  cards: prompt.includes('[INICIAR AULA]') ? [] : [{ it: 'bere', pt: 'beber', frase: 'Io bevo acqua.', forma: 'bevo', frase_pt: 'Eu bebo água.' }],
  revisoes: [], tema: 'comida', ajustes_add: [], ajustes_rm: [],
})}\n\`\`\``;
const text = `✏️ Mangio la pizza.\nChe buono! Cosa bevi?${db}`;
for (let i = 0; i < text.length; i += 7) delta(text.slice(i, i + 7));
out({ type: 'result', is_error: false, result: text, usage: { input_tokens: 10, output_tokens: 5 }, total_cost_usd: 0.01 });
