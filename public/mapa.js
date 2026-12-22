// As 500 palavras da lista e a situação de cada uma.
import { $, $$, api, closeModal, esc, extLinks, openModal, toast } from './util.js';
import { speak } from './voz.js';

const SITUACAO = { ativa: 'já usa', cartao: 'em revisão', falta: 'falta usar' };
let palavras = [], filtro = 'todas', aoMudar = () => {};

export async function loadMapa(refresh) {
  aoMudar = refresh;
  palavras = await api('/api/map');
  render();
}

function render() {
  const cat = $('#mapaCat').value;
  const conta = (s) => palavras.filter((p) => p.situacao === s).length;
  $('#mapaLegenda').innerHTML = Object.entries(SITUACAO).map(([k, v]) => `<span class="leg ${k}">${conta(k)} ${v}</span>`).join('');
  const html = [];
  for (let de = 1; de <= palavras.length; de += 100) {
    const faixa = palavras.filter((p) => p.n >= de && p.n < de + 100);
    const vis = faixa.filter((p) => (filtro === 'todas' || p.situacao === filtro) && (!cat || p.cat === cat));
    if (!vis.length) continue;
    html.push(`<section class="card faixa"><div class="card-head"><h3>${de} a ${de + 99}</h3>
        <span class="muted small">${faixa.filter((p) => p.situacao === 'ativa').length} de ${faixa.length} em uso</span></div>
      <div class="mapa">${vis.map((p) => `<button class="pal ${p.situacao}" data-n="${p.n}" title="${esc(p.pt)} · ${SITUACAO[p.situacao]}">${esc(p.it)}</button>`).join('')}</div></section>`);
  }
  $('#mapaGrade').innerHTML = html.join('') || '<p class="empty-small">Nenhuma palavra com esse filtro.</p>';
}
$('#mapaCat').onchange = render;
$('#mapaFiltro').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  $$('#mapaFiltro button').forEach((x) => x.classList.toggle('on', x === b));
  filtro = b.dataset.f; render();
});

$('#mapaGrade').addEventListener('click', (e) => {
  const p = palavras[(e.target.closest('[data-n]')?.dataset.n ?? 0) - 1];
  if (!p) return;
  openModal(`<h2>${esc(p.it)}</h2>
    <p style="margin:0">${esc(p.pt)} <span class="muted small">· nº ${p.n} · ${SITUACAO[p.situacao]}${p.box ? ` (caixa ${p.box})` : ''}${p.usos ? ` · ${p.usos} ${p.usos === 1 ? 'uso' : 'usos'}` : ''}</span></p>
    <p class="fc-ex" style="margin:0">“${esc(p.frase)}”<br><span class="muted small">${esc(p.frase_pt)}</span></p>
    <div class="row wrap"><button class="btn ghost" data-m="palavra">🔊 Palavra</button><button class="btn ghost" data-m="frase">🔊 Frase</button>${extLinks(p.it, 'btn ghost')}</div>
    <div class="row wrap end">
      ${p.situacao === 'ativa' ? '' : '<button class="btn" data-m="sei">Já sei usar</button>'}
      ${p.box ? '' : '<button class="btn primary" data-m="card">Criar flashcard</button>'}
      <button class="btn" data-close>Fechar</button></div>`);
  $('#modalBody').onclick = async (ev) => {
    const m = ev.target.closest('[data-m]')?.dataset.m;
    if (m === 'palavra') speak(p.it);
    if (m === 'frase') speak(p.frase);
    if (m !== 'sei' && m !== 'card') return;
    const { it, pt } = p;
    try {
      await api('/api/words', { body: { it, pt, ...(m === 'sei' ? { counted: true } : { card: true, example: p.frase, form: p.forma, example_pt: p.frase_pt }) } });
      toast(m === 'sei' ? `“${it}” conta como ativa` : `“${it}” foi para a caixa 1`);
      closeModal(); await loadMapa(aoMudar); aoMudar();
    } catch (err) { toast(err.message); }
  };
});
