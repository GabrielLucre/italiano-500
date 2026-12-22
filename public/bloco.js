// Bloco de treino embutido: aparece na conversa, no fim da aula e no caderno de erros.
import { $, esc } from './util.js';
import { corrigir, lacuna } from './exercicios.js';
import { responder } from './offline.js';
import { speak, voice } from './voz.js';

/** Cartão do baralho → item do bloco, ou null se ele não tem o que perguntar. */
export function itemDoCartao(card) {
  const l = lacuna(card.treino);
  if (!l && !card.pt) return null;
  return {
    pergunta: l ? 'Complete' : 'Como se diz em italiano?',
    html: l ? `${esc(l.antes)}<span class="gap">?</span>${esc(l.depois)}` : esc(card.pt),
    dica: l ? (card.treino.frase_pt || `palavra: ${card.pt ?? ''}`) : '',
    certa: l ? l.resposta : card.it,
    fala: l ? card.treino.frase : card.it,
    gravar: (ok) => responder(card, ok),
  };
}

/** Mostra os itens um a um. aoFim({ acertos, feitos }) roda uma vez, ao terminar ou pular. */
export function criarBloco(itens, { titulo, pular = 'Pular', aoFim = () => {} }) {
  const el = document.createElement('section');
  el.className = 'bloco';
  el.setAttribute('aria-label', titulo);
  let i = 0, acertos = 0, feitos = 0, acabou = false;

  const fim = () => {
    if (acabou) return;
    acabou = true;
    if (feitos) el.innerHTML = `<p class="bloco-fim">✓ ${esc(titulo)}: ${acertos} de ${feitos}</p>`; else el.remove();
    aoFim({ acertos, feitos });
  };
  const mostrar = (focar) => {
    const it = itens[i];
    el.innerHTML = `<div class="bloco-topo"><b>${esc(titulo)}</b>${itens.length > 1 ? `<span class="muted small">${i + 1} de ${itens.length}</span>` : ''}
        <button type="button" class="link" data-b="pular">${esc(pular)}</button></div>
      <p class="muted small">${esc(it.pergunta)}</p>
      <p class="bloco-frase">${it.html}</p>
      ${it.dica ? `<p class="muted small">${esc(it.dica)}</p>` : ''}
      <form class="row"><input class="input" aria-label="Resposta" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"><button class="btn primary">Conferir</button></form>
      <p class="verdict" role="status"></p>`;
    if (focar) $('input', el).focus();
  };
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    const it = itens[i];
    const campo = $('input', el);
    if (campo.disabled) { // já conferido: o botão agora é "Próximo"
      if (++i < itens.length) mostrar(true); else fim();
      return;
    }
    const r = corrigir(campo.value, it.certa);
    const ok = r !== 'errado';
    feitos++; if (ok) acertos++;
    it.gravar(ok);
    campo.disabled = true;
    const v = $('.verdict', el);
    v.className = `verdict ${ok ? 'ok' : 'no'}`;
    v.textContent = r === 'certo' ? '✓ Certo!' : r === 'acento' ? `✓ Certo, mas atenção ao acento: ${it.certa}` : `O certo é “${it.certa}”`;
    const gap = $('.gap', el);
    if (gap) { gap.textContent = it.certa; gap.classList.add(ok ? 'ok' : 'no'); }
    const b = $('form .btn', el);
    b.textContent = i + 1 < itens.length ? 'Próximo' : 'Pronto';
    b.focus();
    if (voice.pronta) speak(it.fala);
  });
  el.addEventListener('click', (e) => { if (e.target.closest('[data-b=pular]')) fim(); });
  if (itens.length) mostrar(false); else queueMicrotask(fim);
  return el;
}
