// Caderno de erros: o que você escreveu, o certo, e o treino em cima disso.
import { $, api, closeModal, esc, openModal, toast } from './util.js';
import { lacuna } from './exercicios.js';
import { criarBloco } from './bloco.js';
import { speak } from './voz.js';

let erros = [], tipo = '';

const itemDoErro = (e) => {
  const l = lacuna({ frase: e.frase, forma: e.certo });
  return {
    pergunta: 'Corrija o que você escreveu:',
    html: `<s>${esc(e.errado)}</s>${l ? `<br>${esc(l.antes)}<span class="gap">?</span>${esc(l.depois)}` : ''}`,
    dica: '', certa: e.certo, fala: e.frase || e.certo,
    gravar: (ok) => api(`/api/mistakes/${e.id}`, { body: { ok } }).catch((err) => toast(err.message)),
  };
};

export async function loadErros() {
  erros = await api('/api/mistakes');
  render();
}
function render() {
  const conta = {};
  for (const e of erros) if (!e.dominado) conta[e.tipo || 'outros'] = (conta[e.tipo || 'outros'] ?? 0) + e.vezes;
  if (tipo && !conta[tipo]) tipo = '';
  const vis = erros.filter((e) => !tipo || (e.tipo || 'outros') === tipo);
  const abertos = vis.filter((e) => !e.dominado);
  $('#errosTopo').innerHTML = Object.entries(conta).sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `<button class="chip ${t === tipo ? 'on' : ''}" aria-pressed="${t === tipo}" data-tipo="${esc(t)}">${esc(t)} · ${n}</button>`).join('');
  $('#btnTreinarErros').hidden = !abertos.length;
  $('#btnTreinarErros').textContent = `Treinar ${Math.min(10, abertos.length)}`;
  $('#errosLista').innerHTML = vis.map((e) => `<li class="${e.dominado ? 'dominado' : ''}" data-id="${e.id}">
      <div><s>${esc(e.errado)}</s> → <b>${esc(e.certo)}</b>
        <span class="muted small">${e.vezes > 1 ? `${e.vezes} vezes` : ''}${e.dominado ? ' ✓ dominado' : e.acertos ? ` · ${e.acertos} de 3 acertos` : ''}</span>
        ${e.frase ? `<p class="ex">${esc(e.frase)}</p>` : ''}</div>
      <div class="row-actions"><button data-e="ouvir" aria-label="Ouvir">🔊</button><button data-e="excluir" aria-label="Excluir este erro">×</button></div></li>`).join('')
    || '<li class="empty-small">Nenhum erro anotado ainda. Eles entram aqui sozinhos, conforme você conversa.</li>';
}
$('#errosTopo').addEventListener('click', (e) => { const t = e.target.closest('[data-tipo]')?.dataset.tipo; if (t) { tipo = t === tipo ? '' : t; render(); } });
$('#errosLista').addEventListener('click', async (e) => {
  const acao = e.target.closest('[data-e]')?.dataset.e;
  const erro = erros.find((x) => x.id == e.target.closest('li')?.dataset.id);
  if (acao === 'ouvir') speak(erro.frase || erro.certo);
  if (acao === 'excluir') { try { await api(`/api/mistakes/${erro.id}`, { method: 'DELETE' }); await loadErros(); } catch (err) { toast(err.message); } }
});
$('#btnTreinarErros').onclick = () => {
  const itens = erros.filter((e) => !e.dominado && (!tipo || (e.tipo || 'outros') === tipo)).slice(0, 10).map(itemDoErro);
  openModal('<h2>Caderno de erros</h2><div id="treinoErros"></div><div class="row end"><button class="btn" data-close>Fechar</button></div>');
  $('#treinoErros').append(criarBloco(itens, { titulo: 'Corrija', pular: 'Terminar', aoFim: ({ feitos }) => { if (!feitos) closeModal(); } }));
  $('#treinoErros input').focus();
  $('#modal').addEventListener('close', () => loadErros().catch(() => {}), { once: true });
};
