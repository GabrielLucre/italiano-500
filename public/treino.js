// Tela Flashcards: cartão, lacuna, ditado e montar frase. Todos movem as mesmas caixas.
import { $, $$, esc, extLinks } from './util.js';
import { MODOS, corrigir, escolherModo, fichas, lacuna } from './exercicios.js';
import { baixarCartoes, cartoesDeHoje, pendentes, responder } from './offline.js';
import { listen, recordAndPlay, speak, voice } from './voz.js';

const REGRA = 'Caixa 1 todo dia, 2 a cada 2 dias, 3 a cada 4, 4 a cada 8. Caixa 5 = aprendida.';
let fila = [], i = 0, acertos = 0, sugestao = null, aoTerminar = () => {};
const preferido = () => (localStorage.treino in MODOS ? localStorage.treino : 'misto');

export const emTreino = () => location.hash === '#flashcards' && !!fila[i] && !$('#modal').open;

export async function loadFlashcards(refresh) {
  aoTerminar = refresh;
  await baixarCartoes().catch(() => {}); // sem rede: usa os cartões guardados
  fila = cartoesDeHoje(); i = 0; acertos = 0;
  render();
}

$('#treinoSeg').innerHTML = Object.entries({ misto: 'Misto', ...MODOS }).map(([k, v]) => `<button data-m="${k}">${v}</button>`).join('');
$('#treinoSeg').addEventListener('click', (e) => {
  const m = e.target.closest('[data-m]')?.dataset.m;
  if (m) { localStorage.treino = m; render(); }
});

const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const campo = (dica) => `<form class="fc-answer" id="fcForm">
    <button type="button" class="icon-btn" id="fcMic" title="Responder falando" aria-label="Responder falando">${MIC}</button>
    <input class="input" id="fcInput" placeholder="${dica}" aria-label="Resposta" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">
    <button class="btn">Conferir</button>
  </form>`;

const verso = (w) => `
  <span class="fc-box chip">caixa ${w.box}</span>
  <span class="fc-label">${esc(w.pt || '')}</span>
  <div class="fc-word">${esc(w.it)}</div>
  ${w.treino ? `<p class="fc-ex">“${esc(w.treino.frase)}”${w.treino.frase_pt ? `<br><span class="muted small">${esc(w.treino.frase_pt)}</span>` : ''}</p>` : ''}
  <p class="verdict" id="verdict" role="status"></p>
  <div class="fc-tools">
    <button class="btn ghost" data-fc="say">🔊 Ouvir</button>
    <button class="btn ghost" data-fc="slow">🐢 Devagar</button>
    <button class="btn ghost" data-fc="rec">🎙 Gravar minha voz</button>
    ${extLinks(w.it, 'btn ghost')}
  </div>`;

/** Cada modo: o que mostrar na frente, qual é a resposta certa e o que falar ao revelar. */
const telas = {
  cartao(w) {
    const l = lacuna(w.treino);
    return {
      frente: `<span class="fc-label">Como se diz em italiano?</span>
        <div class="fc-pt">${esc(w.pt || '(sem tradução)')}</div>
        ${l ? `<p class="fc-ex muted">dica: ${esc(l.antes)}____${esc(l.depois)}</p>` : ''}
        <span class="muted small">${matchMedia('(pointer: coarse)').matches ? 'toque' : 'clique ou espaço'} para virar</span>`,
      abaixo: campo('Digite ou fale (opcional)'), certa: w.it, fala: w.it,
    };
  },
  lacuna(w) {
    const l = lacuna(w.treino);
    return {
      frente: `<span class="fc-label">Complete a frase</span>
        <div class="fc-frase">${esc(l.antes)}<span class="gap">?</span>${esc(l.depois)}</div>
        <p class="muted">${esc(w.treino.frase_pt || `palavra: ${w.pt}`)}</p>`,
      abaixo: campo('O que falta?'), certa: l.resposta, fala: w.treino.frase,
    };
  },
  ditado(w) {
    const texto = w.box >= 3 && w.treino ? w.treino.frase : w.it;
    return {
      frente: `<span class="fc-label">Ouça e escreva ${texto === w.it ? 'a palavra' : 'a frase'}</span>
        <div class="fc-tools"><button class="btn big" data-ouvir="0">🔊 Ouvir</button><button class="btn big ghost" data-ouvir="1">🐢 Devagar</button></div>`,
      abaixo: campo('Escreva o que ouviu'), certa: texto, fala: texto, aoAbrir: () => speak(texto),
    };
  },
  montar(w) {
    const { frase, frase_pt } = w.treino;
    return {
      frente: `<span class="fc-label">Monte a frase em italiano</span>
        ${frase_pt ? `<div class="fc-frase">${esc(frase_pt)}</div>` : '<div class="fc-tools"><button class="btn big" data-ouvir="0">🔊 Ouvir</button></div>'}
        <div class="montada" id="montada" aria-label="Sua frase" aria-live="polite"></div>`,
      abaixo: `<div class="fichas" id="fichas">${fichas(frase).map((t, k) => `<button class="ficha" data-k="${k}">${esc(t)}</button>`).join('')}</div>
        <button class="btn primary" id="btnMontar" disabled>Conferir</button>`,
      certa: frase, fala: frase,
    };
  },
};

let tela = null, mic = null;
function render() {
  const stage = $('#fcStage');
  const w = fila[i];
  $$('#treinoSeg button').forEach((b) => b.classList.toggle('on', b.dataset.m === preferido()));
  $('#fcSub').textContent = w ? `${i + 1} de ${fila.length} para hoje` : REGRA;
  sugestao = null;
  if (!w) {
    const n = pendentes();
    stage.innerHTML = `<div class="fc-done card"><div class="empty-art">${fila.length ? 'Perfetto!' : 'Tutto fatto'}</div>
      <p class="muted">${fila.length ? `Você acertou ${acertos} de ${fila.length}.` : 'Nenhum cartão vencido agora. Os erros da aula viram cartões automaticamente.'}</p>
      ${n ? `<p class="muted small">${n} ${n === 1 ? 'resposta guardada' : 'respostas guardadas'} neste aparelho, à espera de conexão.</p>` : ''}
      <a class="btn primary" href="#aula">Ir para a aula</a></div>`;
    aoTerminar();
    return;
  }
  mic?.abort(); // uma transcrição atrasada não pode cair no cartão seguinte
  const modo = escolherModo(w, i, preferido(), voice.pronta);
  tela = telas[modo](w);
  stage.innerHTML = `
    <div class="fc-progress bar"><div style="width:${(i / fila.length) * 100}%"></div></div>
    <div class="fc" id="fc"><div class="fc-inner">
      <div class="fc-face" id="fcFrente">${tela.frente}</div>
      <div class="fc-face fc-back" id="fcVerso" inert>${verso(w)}</div>
    </div></div>
    <div id="fcAbaixo">${tela.abaixo}</div>
    <div class="fc-btns" id="fcBtns" ${modo === 'cartao' ? '' : 'hidden'}>
      <button class="btn bad" data-fc="no">Errei <span class="kbd">1</span></button>
      <button class="btn good" data-fc="ok">Acertei <span class="kbd">2</span></button>
    </div>`;
  if (modo === 'cartao') $('#fc').onclick = (e) => { if (!e.target.closest('button, a')) virar(); };
  $('#fcForm')?.addEventListener('submit', (e) => { e.preventDefault(); conferir($('#fcInput').value); });
  if ($('#fcMic')) {
    $('#fcMic').onclick = () => {
      if (mic) return mic.stop();
      const m = mic = listen((t, fim) => { $('#fcInput').value = t; if (fim) conferir(t); }, $('#fcMic'));
      m?.addEventListener('end', () => { if (mic === m) mic = null; });
    };
  }
  if (modo === 'montar') ligarFichas();
  if (matchMedia('(pointer: fine)').matches) $('#fcInput')?.focus(); // no celular o teclado cobriria o cartão
  tela.aoAbrir?.();
}

$('#fcStage').addEventListener('click', (e) => {
  const w = fila[i];
  if (!w) return;
  const ouvir = e.target.closest('[data-ouvir]');
  if (ouvir) speak(tela.fala, ouvir.dataset.ouvir === '1');
  const a = e.target.closest('[data-fc]')?.dataset.fc;
  if (a === 'say') speak(w.it);
  if (a === 'slow') speak(w.it, true);
  if (a === 'rec') recordAndPlay(e.target.closest('button'));
  if (a === 'ok' || a === 'no') avancar(a === 'ok');
});

function ligarFichas() {
  const escolhidas = [];
  const total = $$('#fichas .ficha').length;
  const pintar = () => {
    $('#montada').innerHTML = escolhidas.map((b) => `<button class="ficha" data-k="${b.dataset.k}">${b.innerHTML}</button>`).join('');
    $$('#fichas .ficha').forEach((b) => { b.disabled = escolhidas.includes(b); });
    $('#btnMontar').disabled = escolhidas.length < total;
  };
  $('#fichas').onclick = (e) => { const b = e.target.closest('.ficha'); if (b) { escolhidas.push(b); pintar(); } };
  $('#montada').onclick = (e) => {
    const k = e.target.closest('.ficha')?.dataset.k;
    if (k) { escolhidas.splice(escolhidas.findIndex((b) => b.dataset.k === k), 1); pintar(); }
  };
  $('#btnMontar').onclick = () => conferir(escolhidas.map((b) => b.textContent).join(' '));
}

const virado = () => $('#fc')?.classList.contains('flip');
function virar(on = !virado()) {
  $('#fc').classList.toggle('flip', on);
  $('#fcFrente').inert = on;
  $('#fcVerso').inert = !on;
  $('#fcAbaixo').hidden = on; // no celular, abre espaço para Errei/Acertei
  if (on) speakSeDer(tela.fala);
}
const speakSeDer = (t) => { if (voice.pronta) speak(t); }; // sem voz italiana, não abre abas sozinho

function conferir(resposta) {
  if (virado()) return sugestao == null ? undefined : avancar(sugestao);
  if (!resposta.trim()) { $('#fcBtns').hidden = false; return virar(true); }
  const r = corrigir(resposta, tela.certa);
  sugestao = r !== 'errado';
  $('#fcBtns').hidden = false;
  virar(true);
  const v = $('#verdict');
  v.className = `verdict ${sugestao ? 'ok' : 'no'}`;
  v.textContent = r === 'certo' ? '✓ Certo!' : r === 'acento' ? `✓ Certo, mas atenção ao acento: ${tela.certa}`
    : `Você respondeu “${resposta.trim()}”. O certo: “${tela.certa}”`;
  const b = $(`#fcBtns [data-fc=${sugestao ? 'ok' : 'no'}]`);
  b.classList.add('sugerido');
  b.focus();
}

function avancar(ok) {
  responder(fila[i], ok).then(() => aoTerminar());
  if (ok) acertos++;
  i++;
  render();
}

document.addEventListener('keydown', (e) => {
  if (!emTreino() || e.ctrlKey || e.metaKey || e.altKey) return;
  const digitando = document.activeElement?.tagName === 'INPUT' && !$('#fcAbaixo').hidden;
  if (e.key === ' ' && $('#fc').onclick && !digitando && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); virar(); }
  if (virado() && !(digitando && $('#fcInput').value) && (e.key === '1' || e.key === '2')) { e.preventDefault(); avancar(e.key === '2'); }
});
