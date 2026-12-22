// Mini-histórias: lista, leitura com áudio e tradução por frase, e perguntas no fim.
import { $, $$, api, esc, toast } from './util.js';
import { speak } from './voz.js';

let historia = null, criando = false;

export async function loadHistorias() {
  if (!historia) return lista();
}
async function lista() {
  historia = null;
  const hs = await api('/api/stories');
  $('#histLer').hidden = true; $('#histInicio').hidden = false;
  $('#histLista').innerHTML = hs.map((h) => `<li data-id="${h.id}"><button class="hist-abrir" data-h="abrir"><b>${esc(h.titulo)}</b>
      <span class="muted small">${new Date(`${h.created_at}Z`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} · ${h.acertos == null ? 'não respondida' : `${h.acertos} ${h.acertos === 1 ? 'acerto' : 'acertos'}`}</span></button>
      <button class="icon" data-h="excluir" aria-label="Excluir “${esc(h.titulo)}”">×</button></li>`).join('')
    || '<li class="empty-small">Nenhuma história ainda. Escreva um tema, ou deixe em branco, e crie a primeira.</li>';
}

/** Destaca as palavras novas sem tocar no resto do texto. */
function marcar(texto, novas) {
  if (!novas.length) return esc(texto);
  const re = new RegExp(`(?<!\\p{L})(${novas.map((n) => n.palavra.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?!\\p{L})`, 'giu');
  return texto.split(re).map((p, i) => {
    if (i % 2 === 0) return esc(p);
    const n = novas.find((x) => x.palavra.toLowerCase() === p.toLowerCase());
    return `<mark title="${esc(n.pt)}">${esc(p)}</mark>`;
  }).join('');
}

function ler(h) {
  historia = h;
  $('#histInicio').hidden = true;
  const el = $('#histLer');
  el.hidden = false;
  el.innerHTML = `<button class="btn ghost" data-h="voltar">← Histórias</button>
    <article class="card historia">
      <div class="card-head"><h2>${esc(h.titulo)}</h2></div>
      <div class="row wrap"><button class="btn" data-h="tudo">🔊 Ouvir tudo</button><button class="btn ghost" data-h="parar-pt" aria-pressed="false">Mostrar tradução</button></div>
      ${h.frases.map((f, i) => `<div class="hist-frase"><button class="icon" data-h="frase" data-i="${i}" aria-label="Ouvir a frase ${i + 1}">🔊</button>
        <div><p class="it" lang="it">${marcar(f.it, h.novas)}</p><p class="pt muted" hidden>${esc(f.pt)}</p></div></div>`).join('')}
    </article>
    ${h.novas.length ? `<section class="card"><h3>Palavras novas</h3><ul class="hist-novas">${h.novas.map((n, i) => `<li><b>${esc(n.base)}</b> ${esc(n.pt)} <button class="btn ghost" data-h="card" data-i="${i}">+ flashcard</button></li>`).join('')}</ul></section>` : ''}
    <form class="card" id="histQuiz"><h3>Você entendeu?</h3>
      ${h.perguntas.map((p, i) => `<fieldset><legend lang="it">${i + 1}. ${esc(p.pergunta)}</legend>
        ${p.opcoes.map((o, k) => `<label lang="it"><input type="radio" name="q${i}" value="${k}" required> ${esc(o)}</label>`).join('')}</fieldset>`).join('')}
      <button class="btn primary">Conferir</button> <span class="verdict" role="status"></span></form>`;
  $('main').scrollTop = 0;
}

$('#histForm').onsubmit = async (e) => {
  e.preventDefault();
  if (criando) return;
  criando = true;
  const b = $('#histForm .btn');
  b.disabled = true; b.textContent = 'Escrevendo…';
  try {
    const h = await api('/api/stories', { body: { tema: $('#histTema').value }, timeout: 200_000 });
    $('#histTema').value = '';
    ler(h);
  } catch (err) { toast(err.message); } finally { criando = false; b.disabled = false; b.textContent = 'Criar história'; }
};
$('#histLista').addEventListener('click', async (e) => {
  const acao = e.target.closest('[data-h]')?.dataset.h;
  const id = e.target.closest('li')?.dataset.id;
  try {
    if (acao === 'abrir') ler(await api(`/api/stories/${id}`));
    if (acao === 'excluir' && confirm('Excluir esta história?')) { await api(`/api/stories/${id}`, { method: 'DELETE' }); await lista(); }
  } catch (err) { toast(err.message); }
});
$('#histLer').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-h]');
  if (!b) return;
  const a = b.dataset.h;
  if (a === 'voltar') lista().catch((err) => toast(err.message));
  if (a === 'tudo') speak(historia.frases.map((f) => f.it).join(' '));
  if (a === 'frase') speak(historia.frases[b.dataset.i].it);
  if (a === 'parar-pt') {
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', String(on)); b.textContent = on ? 'Esconder tradução' : 'Mostrar tradução';
    $$('.historia .pt').forEach((p) => { p.hidden = !on; });
  }
  if (a === 'card') {
    const n = historia.novas[b.dataset.i];
    const f = historia.frases.find((x) => x.it.toLowerCase().includes(n.palavra.toLowerCase()));
    try {
      await api('/api/words', { body: { it: n.base, pt: n.pt, card: true, example: f?.it, form: n.palavra, example_pt: f?.pt } });
      b.disabled = true; b.textContent = '✓ na caixa 1';
    } catch (err) { toast(err.message); }
  }
});
$('#histLer').addEventListener('submit', async (e) => {
  e.preventDefault();
  let acertos = 0;
  historia.perguntas.forEach((p, i) => {
    const r = $(`input[name=q${i}]:checked`, e.target);
    if (Number(r.value) === p.certa) acertos++;
    $$(`input[name=q${i}]`, e.target).forEach((x) => {
      const l = x.closest('label');
      l.classList.toggle('ok', Number(x.value) === p.certa);
      l.classList.toggle('no', x.checked && Number(x.value) !== p.certa);
    });
  });
  const v = $('.verdict', e.target);
  v.className = `verdict ${acertos === historia.perguntas.length ? 'ok' : ''}`;
  v.textContent = `${acertos} de ${historia.perguntas.length}${acertos === historia.perguntas.length ? '. Bravo!' : ''}`;
  api(`/api/stories/${historia.id}`, { body: { acertos } }).catch((err) => toast(err.message));
});
