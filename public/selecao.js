// O que fazer com um texto da tela: barra ao selecionar e menu do botão direito.
import { $, $$, esc, links, toast } from './util.js';
import { speak, speakable } from './voz.js';

const TEXTO = '.bubble, .fc-face, .words .ex, .words .it, #modalBody p, .historia .it, .erros .ex';
const MAX_CARTAO = 3; // palavras: acima disso é frase, não vira flashcard

const limpar = (t) => t.replace(/\s+/g, ' ').trim().replace(/^[^\p{L}\d]+/u, '').replace(/[\s"“”«»(\[*]+$/u, '');
/** Sem as traduções entre parênteses, a não ser que a seleção seja só isso. */
const falar = (t, devagar) => speak(speakable(t) || t, devagar);
const quantas = (t) => t.split(' ').length;

/** Texto selecionado dentro das áreas de conteúdo, mesmo que a seleção comece ou termine fora delas. */
function selecionado() {
  const sel = getSelection();
  if (!sel?.rangeCount || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  const raiz = $('#modal').open ? $('#modal') : $('.view.on');
  const partes = [];
  for (const el of $$(TEXTO, raiz)) {
    if (!range.intersectsNode(el) || el.closest('[inert]')) continue;
    const r = range.cloneRange();
    if (!el.contains(r.startContainer)) r.setStart(el, 0);
    if (!el.contains(r.endContainer)) r.setEnd(el, el.childNodes.length);
    const copia = r.cloneContents();
    copia.querySelectorAll('.fix, .dica, p, div, .fc-label').forEach((b) => b.append(' ')); // blocos não podem colar um no outro
    copia.querySelectorAll('br').forEach((b) => b.replaceWith(' '));
    partes.push(copia.textContent);
  }
  const texto = limpar(partes.join(' '));
  return texto && /\p{L}/u.test(texto) ? { texto, rect: range.getBoundingClientRect(), range } : null;
}

// ---------- barra ----------
const pop = $('#pop');
export const hidePop = () => { pop.hidden = true; };
/** Diálogo aberto deixa o resto da página inerte: a barra e o menu precisam estar dentro dele. */
const trazer = (el) => { const casa = $('#modal').open ? $('#modal') : document.body; if (el.parentNode !== casa) casa.append(el); };

let popTexto = '';
function showPop() {
  const s = selecionado();
  if (!s) return hidePop();
  popTexto = s.texto;
  const n = quantas(popTexto);
  $('#popWord').textContent = popTexto;
  const mostra = { forvo: n <= 2, wr: n <= 2, rev: n <= 8, card: n <= MAX_CARTAO };
  for (const el of $$('[data-a]', pop)) {
    el.hidden = mostra[el.dataset.a] === false;
    if (el.href !== undefined) el.href = links[el.dataset.a](el.dataset.a === 'gt' ? popTexto : popTexto.toLowerCase());
  }
  trazer(pop);
  pop.hidden = false;
  const r = pop.getBoundingClientRect();
  const { left, width, top, bottom } = s.rect;
  const y = top - r.height - 12 >= 8 ? top - r.height - 12 : bottom + 12; // sem espaço em cima, vai para baixo
  pop.style.left = `${Math.max(8, Math.min(left + width / 2 - r.width / 2, innerWidth - r.width - 8))}px`;
  pop.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
}
document.addEventListener('mouseup', (e) => { if (e.button === 0 && !pop.contains(e.target) && !menu.contains(e.target)) setTimeout(showPop, 10); });
// no toque (e com Shift+setas ou Ctrl+A) a seleção muda sem mouseup
let selT, mouse = false;
document.addEventListener('pointerdown', (e) => { mouse = e.pointerType === 'mouse'; }, true);
document.addEventListener('pointerup', () => { mouse = false; }, true);
document.addEventListener('selectionchange', () => {
  clearTimeout(selT);
  if (mouse || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
  if (getSelection()?.isCollapsed) { if (!pop.contains(document.activeElement)) hidePop(); return; }
  selT = setTimeout(showPop, 350);
});
document.addEventListener('scroll', () => { if (matchMedia('(pointer: fine)').matches) hidePop(); }, true);

// ---------- menu do botão direito ----------
const menu = $('#menu');
let acoes = [], voltarPara = null;

/** Palavra exatamente sob o ponteiro. */
function palavraEm(x, y) {
  const p = document.caretPositionFromPoint?.(x, y);
  const r = p ? null : document.caretRangeFromPoint?.(x, y);
  const node = p?.offsetNode ?? r?.startContainer;
  const at = p?.offset ?? r?.startOffset;
  if (node?.nodeType !== 3 || !node.parentElement?.closest(TEXTO)) return null;
  for (const m of node.data.matchAll(/\p{L}+(?:['’]\p{L}+)*['’]?/gu)) {
    if (at < m.index || at > m.index + m[0].length) continue;
    const alcance = document.createRange();
    alcance.setStart(node, m.index); alcance.setEnd(node, m.index + m[0].length);
    const naPalavra = [...alcance.getClientRects()].some((b) => x >= b.left - 2 && x <= b.right + 2 && y >= b.top - 2 && y <= b.bottom + 2);
    if (naPalavra) return m[0];
  }
  return null;
}

function abrir(itens, x, y, doTeclado) {
  acoes = itens.filter((i) => typeof i.fazer === 'function');
  let k = 0;
  menu.innerHTML = itens.map((i) => {
    if (i.linha) return '<hr aria-hidden="true">';
    if (i.titulo) return `<div class="menu-titulo" aria-hidden="true">${esc(i.titulo)}</div>`;
    const papel = i.marcado === undefined ? 'role="menuitem"' : `role="menuitemcheckbox" aria-checked="${i.marcado}"`;
    return `<button type="button" ${papel} tabindex="-1" data-k="${k++}"><span aria-hidden="true">${i.icone ?? ''}</span>${esc(i.nome)}</button>`;
  }).join('');
  hidePop();
  voltarPara = document.activeElement;
  trazer(menu);
  if (menu.matches(':popover-open')) menu.hidePopover();
  menu.showPopover();
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, x + r.width > innerWidth - 8 ? x - r.width : x)}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
  if (doTeclado) $('button', menu).focus(); else menu.focus();
}
const fechar = () => { if (menu.matches(':popover-open')) menu.hidePopover(); };
menu.addEventListener('toggle', (e) => {
  if (e.newState === 'closed' && (menu.contains(document.activeElement) || document.activeElement === document.body)) voltarPara?.focus?.({ preventScroll: true });
});
menu.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const { fazer } = acoes[b.dataset.k];
  fechar();
  fazer();
});
menu.addEventListener('pointermove', (e) => { e.target.closest('button')?.focus({ preventScroll: true }); });
menu.addEventListener('contextmenu', (e) => e.preventDefault());
menu.addEventListener('keydown', (e) => {
  const bs = $$('button', menu);
  const i = bs.indexOf(document.activeElement);
  const alvo = { ArrowDown: (i + 1) % bs.length, ArrowUp: (i <= 0 ? bs.length : i) - 1, Home: 0, End: bs.length - 1 }[e.key];
  if (e.key === 'Tab') { e.preventDefault(); fechar(); }
  if (alvo !== undefined) { e.preventDefault(); bs[alvo].focus(); }
  e.stopPropagation(); // os atalhos dos flashcards (espaço, 1, 2) não valem aqui
});
addEventListener('resize', fechar);
addEventListener('hashchange', fechar);

const abrirSite = (url) => window.open(url, '_blank', 'noopener');
const copiar = (t) => (navigator.clipboard?.writeText(t) ?? Promise.reject()).then(() => toast('Copiado'), () => toast('Não consegui copiar'));

/** criarCartao(palavra), perguntar(texto) ou null, e itensDaTela(alvo) → itens extras. */
export function ligarSelecao({ criarCartao, perguntar, itensDaTela }) {
  pop.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'speak') falar(popTexto);
    if (a === 'slow') falar(popTexto, true);
    if (a === 'card' && await criarCartao(popTexto)) hidePop();
  });

  const doTexto = (t) => {
    const n = quantas(t);
    const pergunta = perguntar();
    return [
      { titulo: t },
      { icone: '🔊', nome: 'Ouvir', fazer: () => falar(t) },
      { icone: '🐢', nome: 'Ouvir devagar', fazer: () => falar(t, true) },
      { linha: true },
      n <= MAX_CARTAO && { icone: '🗂', nome: 'Criar flashcard', fazer: () => criarCartao(t) },
      pergunta && { icone: '💬', nome: 'Perguntar ao tutor', fazer: () => pergunta(t) },
      { icone: '📋', nome: 'Copiar', fazer: () => copiar(t) },
      { linha: true },
      { icone: '↗', nome: 'Traduzir no Google', fazer: () => abrirSite(links.gt(t)) },
      n <= 8 && { icone: '↗', nome: 'Exemplos no Reverso', fazer: () => abrirSite(links.rev(t.toLowerCase())) },
      n <= 2 && { icone: '↗', nome: 'Pronúncia no Forvo', fazer: () => abrirSite(links.forvo(t.toLowerCase())) },
      n <= 2 && { icone: '↗', nome: 'WordReference', fazer: () => abrirSite(links.wr(t.toLowerCase())) },
    ];
  };

  let apertado = false, espera = null;
  addEventListener('pointerdown', (e) => { if (e.button === 2) apertado = true; }, true);
  // no Linux e no Mac o evento vem ao apertar; abrir só ao soltar, senão o próprio soltar fecharia o menu
  addEventListener('pointerup', (e) => { if (e.button === 2) { apertado = false; const f = espera; espera = null; if (f) setTimeout(f); } }, true);

  document.addEventListener('contextmenu', (e) => {
    const alvo = e.target;
    if (e.shiftKey || e.pointerType === 'touch') return;                 // Shift: menu do navegador; toque: seleção normal
    if (alvo.closest('input, textarea, select, a[href], #login')) return; // colar, corretor, abrir em nova aba
    e.preventDefault();
    const s = selecionado();
    const teclado = !apertado && e.button !== 2;
    const { clientX: x, clientY: y } = e;
    const naSelecao = s && (teclado || [...s.range.getClientRects()].some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom));
    const chip = alvo.closest('[data-w], [data-say], .pal');
    const texto = naSelecao ? s.texto : chip ? limpar(chip.dataset.w ?? chip.textContent) : palavraEm(x, y);
    const daTela = itensDaTela(alvo, !!texto);
    const itens = [...(texto ? doTexto(texto) : []), texto && daTela.length && { linha: true }, ...daTela].filter(Boolean);
    const f = () => abrir(itens, x, y, teclado);
    if (apertado) espera = f; else f();
  });
}
