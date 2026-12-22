// Interface do Italiano 500. Todo estado vem da API (banco SQLite).
import { $, $$, OfflineError, api, apiTurn, closeModal, enc, esc, extLinks, links, localDay, openModal, toast } from './util.js';
import { hidePop, ligarSelecao } from './selecao.js';
import { falando, listen, onVoices, shutUp, speak, speakable, unlockVoice, voice } from './voz.js';
import { baixarCartoes, cartoesDeHoje } from './offline.js';
import { loadFlashcards } from './treino.js';
import { loadMapa } from './mapa.js';
import { criarBloco, itemDoCartao } from './bloco.js';
import { loadErros } from './erros.js';
import { loadHistorias } from './historias.js';

// ---------- roteiro para o ChatGPT voz ----------
async function openGptVoice(focus) {
  const s = await api('/api/state');
  const recent = s.conhecidas.slice(0, 60).join(', ');
  const prompt = focus
    ? `Quero treinar a pronúncia desta frase em italiano: "${focus}". Vou repeti-la por voz; corrija minha pronúncia som por som, em português, e peça para eu repetir até ficar bom. Depois faça 2 perguntas simples usando as mesmas palavras.`
    : `Ciao! Sou brasileiro e estou aprendendo italiano pelo método das 500 palavras (já uso ${s.total}). Vamos conversar por voz.
Regras: fale devagar, frases curtas, quase só palavras muito frequentes. ${recent ? `Palavras que já conheço: ${recent}.` : ''}
${s.faltam.length ? `Tente me fazer usar estas, que ainda não uso: ${s.faltam.slice(0, 8).join(', ')}.` : ''}
${s.caixas_1_2.length ? `Quero praticar especialmente: ${s.caixas_1_2.join(', ')}.` : ''}
Quando eu pronunciar algo errado, me diga em português como soa e peça para eu repetir. Termine cada fala com uma pergunta.
${s.erros.length ? `Costumo errar isto (errado → certo), me ajude a acertar: ${s.erros.join('; ')}.` : ''}
${s.missao ? `Vamos encenar: você é ${s.missao.papel}. Quero conseguir: ${s.missao.objetivos.map((o) => o.texto.toLowerCase()).join('; ')}. Comece a cena.`
    : `${s.tema ? `Tema: ${s.tema}. ` : ''}Comece me perguntando algo simples.`}`;
  await navigator.clipboard?.writeText(prompt).catch(() => {});
  window.open(links.gpt(prompt), '_blank');
  toast('Roteiro copiado. No ChatGPT, toque no ícone de voz 🎧');
}

// ---------- texto selecionado e botão direito ----------
async function criarCartao(word) {
  const pt = prompt(`Tradução de "${word}" (opcional):`);
  if (pt === null) return false;
  try {
    await api('/api/words', { body: { it: word, pt, card: true } });
    toast(`“${word}” foi para a caixa 1`);
    refreshStats();
    return true;
  } catch (err) { toast(err.message); return false; }
}
const aulaAberta = () => $('#view-aula').classList.contains('on') && !$('#composer').hidden && !$('#modal').open;
ligarSelecao({
  criarCartao,
  perguntar: () => aulaAberta() && ((t) => {
    $('#input').value = `PAUSA: o que significa “${t}”?`;
    autosize(); $('#input').focus();
  }),
  itensDaTela(alvo, temTexto) {
    const msg = alvo.closest('.msg.tutor');
    const linha = alvo.closest('#wordRows tr');
    const itens = [];
    if (msg?.fala) itens.push(
      { icone: '🔊', nome: 'Ouvir a resposta inteira', fazer: () => speak(msg.fala) },
      { icone: '🎧', nome: 'Treinar no ChatGPT voz', fazer: () => openGptVoice(msg.fala) },
    );
    if (linha) itens.push({ icone: '✎', nome: 'Editar palavra', fazer: () => editWordModal(vocab.find((w) => w.id == linha.dataset.id)) });
    if (falando()) itens.push({ icone: '⏹', nome: 'Parar de falar', fazer: shutUp });
    if (temTexto || itens.length || $('#modal').open) return itens;
    return [
      { icone: '🔊', nome: 'Ouvir sempre as respostas', marcado: !!localStorage.autoSpeak, fazer: () => $('#btnAuto').click() },
      { icone: '＋', nome: 'Adicionar palavra', fazer: () => editWordModal(null) },
      location.hash !== '#flashcards' && { icone: '🗂', nome: 'Revisar flashcards', fazer: () => { location.hash = 'flashcards'; } },
      aulaAberta() && { linha: true },
      aulaAberta() && { icone: '🎤', nome: 'Ditar em italiano', fazer: () => $('#btnMic').click() },
      aulaAberta() && { icone: '🏁', nome: 'Encerrar aula', fazer: () => $('#btnEnd').click() },
    ].filter(Boolean);
  },
});

// ---------- formatação das mensagens do tutor ----------
function formatTutor(text) {
  return esc(text)
    .replace(/^✏️\s*(.+)$/m, '<span class="fix">✏️ $1</span>')
    .replace(/\n*^💡\s*(.+)$/m, '<span class="dica">💡 $1</span>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(?<!\*)\*(?!\*)(.+?)\*/g, '<em>$1</em>')
    .replace(/\(([^)]{1,60})\)/g, '<span class="tr">($1)</span>')
    .replace(/<\/span>\n/, '</span>');
}

function metaChips(meta) {
  if (!meta) return '';
  const c = [];
  if (meta.novas?.length) c.push(`<span class="chip new">+${meta.novas.length} ${meta.novas.map(esc).join(', ')}</span>`);
  if (meta.extras?.length) c.push(`<span class="chip" title="Palavras novas fora da lista das 500">+ extra: ${meta.extras.map(esc).join(', ')}</span>`);
  if (meta.usadas?.length) c.push(`<span class="chip">↻ ${meta.usadas.map(esc).join(', ')}</span>`);
  for (const w of meta.cards || []) c.push(`<span class="chip card">🗂 ${esc(w)}</span>`);
  for (const r of meta.revisoes || []) c.push(`<span class="chip ${r.ok ? 'ok' : 'card'}">${r.ok ? '✓' : '✗'} ${esc(r.it)} → c${r.box}</span>`);
  for (const a of meta.ajustes || []) c.push(`<span class="chip adj">⚙ ${esc(a)}</span>`);
  for (const e of meta.erros || []) c.push(`<span class="chip erro"><s>${esc(e.errado)}</s> ${esc(e.certo)}</span>`);
  for (const o of meta.objetivos || []) c.push(`<span class="chip ok">🎯 ${esc(o)}</span>`);
  if (meta.db_ok === false) c.push('<span class="chip card" title="O modelo não mandou o bloco de registro: nada desta resposta foi gravado no banco. Reenvie ou use os botões + card.">⚠ não gravou no banco</span>');
  if (meta.total != null) c.push(`<span class="chip" title="${esc(usageTitle(meta))}">📊 ${meta.total}/500</span>`);
  return c.join('');
}

function usageTitle(meta) {
  const u = meta.uso;
  if (!u) return '';
  const usd = u.usd != null ? ` · ~US$ ${u.usd.toFixed(4)}` : '';
  return `${meta.modelo || meta.provider || ''}${meta.sessao && meta.sessao !== 'nenhuma' ? ` (sessão ${meta.sessao})` : ''} · entrada ${u.entrada} · cache ${u.cache_lido} lido / ${u.cache_gravado} gravado · saída ${u.saida}${usd}`;
}
function lessonUsage(messages) {
  const t = { tokens: 0, usd: 0 };
  for (const m of messages) {
    const u = m.meta?.uso; if (!u) continue;
    t.tokens += u.entrada + u.cache_lido + u.cache_gravado + u.saida;
    t.usd += u.usd || 0;
  }
  return t;
}

function messageEl(m) {
  const el = document.createElement('div');
  el.className = `msg ${m.role}`;
  el.meta = m.meta;
  if (m.role === 'user') {
    el.innerHTML = `<div class="bubble">${esc(m.content)}</div>`;
  } else {
    el.fala = speakable(m.content);
    el.innerHTML = `<div class="bubble">${formatTutor(m.content)}</div>
      <div class="msg-tools">
        <button data-t="speak" title="Ouvir">🔊 Ouvir</button>
        <button data-t="slow" title="Ouvir devagar">🐢</button>
        <button data-t="copy" title="Copiar">📋</button>
        <button data-t="gpt" title="Treinar pronúncia desta fala no ChatGPT">🎧 Treinar</button>
        ${metaChips(m.meta)}
      </div>`;
    el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-t]')?.dataset.t;
      const say = el.fala;
      if (t === 'speak') speak(say);
      if (t === 'slow') speak(say, true);
      if (t === 'copy') navigator.clipboard?.writeText(m.content).then(() => toast('Copiado'), () => toast('Não consegui copiar'));
      if (t === 'gpt') openGptVoice(say);
    });
  }
  return el;
}

// ---------- AULA ----------
const chatEl = $('#chat');
let busy = false, rec = null;

const wordChips = (words, cls, empty) => (words.length
  ? words.map((w) => `<button class="chip ${cls}" data-w="${esc(w)}">${esc(w)}</button>`).join('')
  : `<span class="muted small">${empty}</span>`);

// ---------- situações e missão ----------
let situacao = '';
async function renderSituacoes() {
  const lista = [{ id: '', icone: '💬', nome: 'Conversa livre' }, ...await api('/api/situacoes')];
  $('#situacoes').innerHTML = lista.map((s) => `<button type="button" data-s="${s.id}" aria-pressed="${s.id === situacao}"><span aria-hidden="true">${s.icone}</span>${esc(s.nome)}</button>`).join('');
}
$('#situacoes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-s]'); if (!b) return;
  situacao = b.dataset.s;
  $$('#situacoes button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  $('#topicInput').hidden = !!situacao;
});
function renderMissao(m) {
  const el = $('#missao');
  el.hidden = !m;
  if (!m) return;
  const n = m.objetivos.filter((o) => o.feito).length;
  el.innerHTML = `<summary>${m.icone} <b>${esc(m.nome)}</b> <span class="muted small">${n} de ${m.objetivos.length}</span></summary>
    <ul>${m.objetivos.map((o) => `<li class="${o.feito ? 'feito' : ''}"><span aria-hidden="true">${o.feito ? '✓' : '○'}</span> ${esc(o.texto)}${o.feito ? '<span class="sr">(feito)</span>' : ''}</li>`).join('')}</ul>`;
}

// ---------- flashcards na conversa ----------
const cartoesNaAula = () => localStorage.cartoesNaAula !== 'nao';
const jaMostrados = new Set();
/** Antes da aula: até 5 cartões vencidos. Resolve quando o aluno termina ou pula. */
async function aquecimento() {
  if (!cartoesNaAula()) return;
  await baixarCartoes().catch(() => {});
  const itens = cartoesDeHoje().map(itemDoCartao).filter(Boolean).slice(0, 5);
  if (!itens.length) return;
  await new Promise((fim) => { chatEl.append(criarBloco(itens, { titulo: 'Aquecimento', pular: 'Ir para a conversa', aoFim: fim })); });
  refreshStats();
}
/** A cada 4 mensagens, um cartão entre as falas: de preferência algo errado antes nesta aula, nunca o que acabou de errar. */
async function cartaoNaConversa(agora) {
  if (!cartoesNaAula() || $$('.msg.user', chatEl).length % 4) return;
  await baixarCartoes().catch(() => {});
  if (busy || !$('#view-aula').classList.contains('on')) return;
  const daAula = new Set($$('.msg.tutor', chatEl).flatMap((m) => m.meta?.cards || []));
  const card = cartoesDeHoje().filter((c) => !agora.includes(c.it) && !jaMostrados.has(c.id) && itemDoCartao(c))
    .sort((a, b) => daAula.has(b.it) - daAula.has(a.it))[0];
  if (!card) return;
  jaMostrados.add(card.id);
  chatEl.append(criarBloco([itemDoCartao(card)], { titulo: 'Cartão rápido', aoFim: () => refreshStats() }));
  scrollChat();
}

let pollT;
async function loadLesson() {
  if (busy) return; // há uma resposta chegando nesta página: redesenhar apagaria o texto ao vivo
  clearTimeout(pollT);
  const { lesson: open, messages, respondendo, missao } = await api('/api/lesson');
  if (busy) return;
  const lesson = messages.length || respondendo ? open : null; // aberta sem nenhuma resposta = ainda não começou
  showLesson(lesson);
  renderMissao(lesson && missao);
  messages.forEach((m) => chatEl.append(messageEl(m)));
  if (respondendo) { // a página foi recarregada (ou é outro aparelho) no meio de uma resposta
    if (respondendo.texto !== '[INICIAR AULA]') chatEl.append(messageEl({ role: 'user', content: respondendo.texto }));
    typing(true);
    pollT = setTimeout(() => location.hash.slice(1) in { '': 1, aula: 1 } && loadLesson().catch(() => {}), 1500);
  }
  renderSide(messages);
  if (lesson) scrollChat(); else chatEl.scrollTop = 0;
}
function showLesson(lesson) {
  $$('.msg, .err, .bloco', chatEl).forEach((n) => n.remove());
  $('#chatEmpty').hidden = !!lesson;
  $('#composer').hidden = !lesson;
  $('#btnEnd').hidden = !lesson;
  $('#lessonTitle').textContent = lesson ? `Aula ${lesson.id ?? ''}` : 'Nova aula';
  $('#lessonSub').textContent = lesson?.topic ? `Tema: ${lesson.topic}` : 'Converse em italiano. Pode misturar português quando faltar palavra.';
}
async function renderSide(messages) {
  const novas = messages.flatMap((m) => [...(m.meta?.novas || []), ...(m.meta?.extras || [])]);
  $('#lessonNew').innerHTML = wordChips(novas, 'new', 'Nenhuma palavra nova ainda.');
  const s = await api('/api/state').catch(() => null);
  if (!s) return;
  $('#lessonBoxes').innerHTML = wordChips(s.caixas_1_2, 'card', 'Nada ainda.');
  $('#lessonFaltam').innerHTML = s.faltam.slice(0, 10).map((f) => {
    const [, it, pt] = f.match(/^(.+?) \((.+)\)$/);
    return `<button class="chip" data-w="${esc(it)}" title="${esc(pt)}">${esc(it)}</button>`;
  }).join('') || '<span class="muted small">Você já usou todas!</span>';
  $('#lessonErros').innerHTML = s.erros.length ? s.erros.map((e) => `<li>${esc(e)}</li>`).join('') : '<li class="muted">Nenhum ainda.</li>';
  $('#lessonAdj').innerHTML = s.ajustes.length ? s.ajustes.map((a) => `<li>${esc(a)}</li>`).join('') : '<li class="muted">Nenhum.</li>';
}
$('.lesson-side').addEventListener('click', (e) => { const w = e.target.closest('[data-w]')?.dataset.w; if (w) speak(w); });
const scrollChat = () => requestAnimationFrame(() => { chatEl.scrollTop = chatEl.scrollHeight; });

function typing(on) {
  $('.typing-wrap', chatEl)?.remove();
  if (on) {
    chatEl.insertAdjacentHTML('beforeend', '<div class="msg tutor typing-wrap"><div class="bubble typing"><i></i><i></i><i></i></div></div>');
    scrollChat();
  }
}

/** Pede uma resposta ao tutor e mostra o texto conforme ele escreve. */
async function tutorTurn(path, body) {
  busy = true;
  $('#btnSend').disabled = $('#btnEnd').disabled = true;
  if (localStorage.autoSpeak) unlockVoice();
  shutUp();
  chatEl.setAttribute('aria-busy', 'true');
  typing(true);
  let live = null;
  try {
    const r = await apiTurn(path, body, (text) => {
      if (!text.trim()) { live?.remove(); live = null; return typing(true); }
      const stick = chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < 80;
      if (!live) {
        typing(false);
        live = document.createElement('div');
        live.className = 'msg tutor';
        live.innerHTML = '<div class="bubble"></div>';
        chatEl.append(live);
      }
      live.firstChild.innerHTML = formatTutor(text);
      if (stick) chatEl.scrollTop = chatEl.scrollHeight;
    });
    chatEl.append(messageEl({ role: 'tutor', content: r.text, meta: r.meta }));
    if (r.meta?.novas?.length) celebrate(r.meta.novas.length);
    if (localStorage.autoSpeak && voice.pronta) speak(speakable(r.text));
    if (r.meta?.objetivos?.length) toast(`🎯 ${r.meta.objetivos.join(' · ')}`);
    api('/api/lesson').then(({ messages, missao }) => { renderSide(messages); renderMissao(missao); }).catch(() => {});
    refreshStats();
    return r;
  } finally {
    typing(false);
    live?.remove();
    busy = false;
    $('#btnSend').disabled = $('#btnEnd').disabled = false;
    chatEl.removeAttribute('aria-busy');
    scrollChat();
  }
}

async function send(text) {
  if (busy || !text.trim()) return;
  rec?.abort();
  $('.err', chatEl)?.remove();
  $$('.bloco', chatEl).forEach((b) => { if ($('input:enabled', b)) b.remove(); }); // cartão ignorado não conta como erro
  const mine = messageEl({ role: 'user', content: text });
  chatEl.append(mine);
  $('#input').value = ''; autosize();
  try {
    const r = await tutorTurn('/api/chat', { text });
    cartaoNaConversa(r.meta?.cards || []).catch(() => {});
  } catch (e) {
    if (e instanceof OfflineError) { // o computador pode ter terminado e gravado mesmo assim
      const ok = await loadLesson().then(() => true, () => false);
      if (ok && $$('.msg.user .bubble', chatEl).pop()?.textContent === text) return;
    }
    mine.remove();
    if (!$('#input').value) { $('#input').value = text; autosize(); }
    chatEl.insertAdjacentHTML('beforeend', `<p class="err" role="alert">⚠️ ${esc(e.message)}. Sua mensagem voltou para a caixa de texto.</p>`);
    scrollChat();
  } finally {
    if (matchMedia('(pointer: fine)').matches) $('#input').focus();
  }
}
function celebrate(n) {
  const b = $('#miniTotal');
  b.classList.remove('celebrate'); void b.offsetWidth; b.classList.add('celebrate');
  toast(`+${n} ${n === 1 ? 'palavra nova' : 'palavras novas'}! Bravo!`);
}

$('#btnStart').onclick = async () => {
  if (busy) return;
  const topic = $('#topicInput').value.trim();
  showLesson({ topic });
  $('#composer').hidden = $('#btnEnd').hidden = true;
  jaMostrados.clear();
  try {
    await aquecimento();
    $('#composer').hidden = $('#btnEnd').hidden = false;
    await tutorTurn('/api/lesson/start', { topic: situacao ? '' : topic, situacao });
    $('#topicInput').value = '';
  } catch (e) { toast(e.message); }
  loadLesson().catch(() => showLesson(null));
};
$('#btnEnd').onclick = async () => {
  try {
    const s = await api('/api/lesson/end', { method: 'POST', body: {} });
    shutUp();
    if (s) showLessonModal(s.id, true);
    loadLesson(); refreshStats();
  } catch (e) { toast(e.message); }
};
const paintAuto = () => {
  $('#btnAuto').setAttribute('aria-pressed', String(!!localStorage.autoSpeak));
};
$('#btnAuto').onclick = () => {
  if (localStorage.autoSpeak) { delete localStorage.autoSpeak; shutUp(); } else { localStorage.autoSpeak = 1; unlockVoice(); }
  paintAuto();
};
paintAuto();
$('#btnGpt').onclick = () => openGptVoice();
$('#form').onsubmit = (e) => { e.preventDefault(); send($('#input').value); };
$('#input').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey) return;
  e.preventDefault();
  if (e.isComposing || e.keyCode === 229) return; // Enter que só confirma um acento ou sugestão
  send($('#input').value);
});
const autosize = () => { const i = $('#input'); i.style.height = 'auto'; i.style.height = `${Math.min(i.scrollHeight, 180)}px`; };
$('#input').addEventListener('input', autosize);
$$('.quick [data-cmd]').forEach((b) => (b.onclick = () => send(b.dataset.cmd)));
$('#btnMic').onclick = () => {
  if (rec) return rec.stop();
  const base = $('#input').value ? `${$('#input').value} ` : '';
  rec = listen((t) => { $('#input').value = base + t; autosize(); }, $('#btnMic'));
  if (!rec) return;
  const campo = $('#input');
  const { placeholder } = campo;
  campo.placeholder = '🎤 Ouvindo… fale em italiano';
  rec.addEventListener('transcrevendo', () => { campo.placeholder = '✍️ Escrevendo o que você disse…'; });
  rec.addEventListener('end', () => { rec = null; campo.placeholder = placeholder; });
};

// ---------- PAINEL ----------
let metaCompleta = null; // null = primeira leitura: não comemora de novo ao recarregar
async function refreshStats() {
  const s = await api('/api/stats').catch(() => null);
  if (!s) { // sem rede, ao menos o número de cartões do aparelho
    const n = cartoesDeHoje().length;
    $('#dueBadge').hidden = !n; $('#dueBadge').textContent = n;
    return null;
  }
  const pct = Math.min(s.total / s.goal, 1);
  $('#miniTotal').textContent = s.total;
  $('#miniBar').style.width = `${pct * 100}%`;
  $('#miniToday').textContent = `+${s.today} hoje`;
  $('#miniStreak').textContent = `🔥 ${s.streak} ${s.streak === 1 ? 'dia' : 'dias'}`;
  $('#dueBadge').hidden = !s.due;
  $('#dueBadge').textContent = s.due;
  const linhas = [['novas', 'palavras novas'], ['cartoes', 'cartões']].filter(([k]) => s.dia[k].meta > 0);
  $$('[data-dia]').forEach((el) => {
    el.innerHTML = linhas.map(([k, nome]) => {
      const { feito, meta } = s.dia[k];
      return `<label>${feito >= meta ? '✓' : ''} ${Math.min(feito, meta)} de ${meta} ${nome}<progress max="${meta}" value="${Math.min(feito, meta)}"></progress></label>`;
    }).join('');
  });
  const completa = linhas.length > 0 && linhas.every(([k]) => s.dia[k].feito >= s.dia[k].meta);
  if (completa && metaCompleta === false) toast('🎉 Meta de hoje completa!');
  metaCompleta = completa;
  return s;
}

async function loadDashboard() {
  const s = await refreshStats();
  if (!s) throw new OfflineError();
  $('#heroTotal').textContent = s.total;
  $('#ring').style.strokeDashoffset = 326.7 * (1 - Math.min(s.total / s.goal, 1));
  const left = s.goal - s.total;
  $('#heroMsg').textContent = left > 0 ? `faltam ${left} para a conversa básica` : 'meta atingida: hora da gramática!';
  $('#heroExtras').textContent = s.extras ? `+ ${s.extras} fora da lista` : '';
  $('#stToday').textContent = s.today;
  $('#stStreak').textContent = s.streak;
  $('#stLessons').textContent = s.lessons;
  $('#stDue').textContent = s.due;

  // barras: últimos 30 dias
  const map = Object.fromEntries(s.perDay.map((d) => [d.day, d]));
  const days = [...Array(30)].map((_, i) => {
    const d = new Date(); d.setDate(d.getDate() - 29 + i);
    const k = localDay(d);
    return { k, d, n: map[k]?.novas || 0 };
  });
  const max = Math.max(5, ...days.map((d) => d.n));
  const W = 900, H = 160, bw = W / 30;
  $('#chartDays').innerHTML = `<svg viewBox="0 0 ${W} ${H}"><line class="axis" x1="0" x2="${W}" y1="${H - 18}" y2="${H - 18}"/>
    ${days.map((d, i) => {
      const h = (d.n / max) * (H - 30);
      return `<rect class="bar-r" x="${i * bw + 3}" y="${H - 18 - h}" width="${bw - 6}" height="${Math.max(h, d.n ? 2 : 0)}" rx="3"><title>${d.d.toLocaleDateString('pt-BR')}: ${d.n} novas</title></rect>
        ${i % 5 === 4 || i === 29 ? `<text x="${i * bw + bw / 2}" y="${H - 4}" text-anchor="middle">${d.d.getDate()}/${d.d.getMonth() + 1}</text>` : ''}
        ${d.n ? `<text x="${i * bw + bw / 2}" y="${H - 22 - h}" text-anchor="middle">${d.n}</text>` : ''}`;
    }).join('')}
  </svg>`;

  const bmax = Math.max(1, ...Object.values(s.boxes));
  $('#boxes').innerHTML = [1, 2, 3, 4, 5].map((b) => `<div><b>${s.boxes[b]}</b><i style="height:${(s.boxes[b] / bmax) * 100}%"></i>${b === 5 ? 'aprendida' : `caixa ${b}`}</div>`).join('');

  const lessons = await api('/api/lessons');
  $('#lessonList').innerHTML = lessons.length ? lessons.map((l) => `
    <div class="lesson-row" data-id="${l.id}">
      <b>Aula ${l.id}</b>
      <span>${esc(l.topic || 'sem tema')}<br><span class="muted small">${new Date(l.started_at + 'Z').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} · ${l.mensagens} mensagens</span></span>
      ${l.ended_at ? '' : '<span class="pill live">em andamento</span>'}
      <span class="pill">+${l.novas}</span>
    </div>`).join('') : '<p class="muted">Nenhuma aula ainda.</p>';
}
$('#lessonList').addEventListener('click', (e) => { const id = e.target.closest('[data-id]')?.dataset.id; if (id) showLessonModal(id); });
$('[data-go=flashcards]').onclick = () => (location.hash = 'flashcards');

async function showLessonModal(id, treinar = false) {
  const l = await api(`/api/lessons/${id}`);
  if (treinar) await baixarCartoes().catch(() => {});
  openModal(`<h2>Aula ${l.id}${l.topic ? ` · ${esc(l.topic)}` : ''}</h2>
    <div class="chips">${l.novas.length ? l.novas.map((w) => `<span class="chip new">${esc(w.it)}${w.pt ? ` · ${esc(w.pt)}` : ''}</span>`).join('') : '<span class="muted">Nenhuma palavra nova.</span>'}</div>
    ${l.cards.length ? `<div class="chips">${l.cards.map((w) => `<span class="chip card">🗂 ${esc(w.it)}</span>`).join('')}</div>` : ''}
    ${l.missao ? `<p class="small" style="margin:0">${l.missao.icone} ${esc(l.missao.nome)}: ${l.missao.objetivos.filter((o) => o.feito).length} de ${l.missao.objetivos.length} objetivos</p>` : ''}
    ${l.erros.length ? `<div class="chips">${l.erros.map((e) => `<span class="chip erro"><s>${esc(e.errado)}</s> ${esc(e.certo)}</span>`).join('')}</div>` : ''}
    <div id="treinoFinal"></div>
    ${(() => { const u = lessonUsage(l.messages); return u.tokens ? `<p class="muted small">Uso do modelo nesta aula: ${u.tokens.toLocaleString('pt-BR')} tokens · ~US$ ${u.usd.toFixed(3)} (valor de tabela; no Claude sai da assinatura)</p>` : ''; })()}
    <div class="modal-chat"></div>
    <div class="row" style="justify-content:flex-end"><button class="btn" data-close>Fechar</button></div>`);
  const box = $('#modalBody .modal-chat');
  l.messages.forEach((m) => box.append(messageEl(m)));
  if (!treinar || !cartoesNaAula()) return;
  const daAula = new Set(l.cards.map((c) => c.it));
  const itens = cartoesDeHoje().filter((c) => daAula.has(c.it)).map(itemDoCartao).filter(Boolean);
  if (itens.length) $('#treinoFinal').append(criarBloco(itens, { titulo: 'Treine o que você errou', aoFim: () => refreshStats() }));
}

// ---------- VOCABULÁRIO ----------
let vocabFilter = 'all', vocab = [];
$('#vocabTabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]'); if (!b) return;
  localStorage.vocabTab = b.dataset.v;
  loadVocabView().catch((err) => toast(err.message));
});
function loadVocabView() {
  const aba = ['mapa', 'erros'].includes(localStorage.vocabTab) ? localStorage.vocabTab : 'minhas';
  $$('#vocabTabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === aba));
  $('#vocabMinhas').hidden = aba !== 'minhas'; $('#vocabMapa').hidden = aba !== 'mapa'; $('#vocabErros').hidden = aba !== 'erros';
  return Promise.all([loadVocab(), aba === 'mapa' && loadMapa(refreshStats), aba === 'erros' && loadErros()]);
}
async function loadVocab() {
  const words = vocab = await api(`/api/words?q=${enc($('#vocabSearch').value)}&filter=${vocabFilter}`);
  const s = await api('/api/stats');
  $('#vocabSub').textContent = `${s.total} das 500 em uso${s.extras ? ` · ${s.extras} fora da lista` : ''} · ${Object.values(s.boxes).reduce((a, b) => a + b, 0)} com flashcard`;
  $('#vocabEmpty').hidden = words.length > 0;
  $('#wordRows').innerHTML = words.map((w) => `
    <tr data-id="${w.id}">
      <td data-l="Italiano"><span class="it" data-say="${esc(w.it)}" title="Ouvir">${esc(w.it)}</span>${w.counted ? '' : ' <span class="muted small">(ainda não usou)</span>'}${w.freq ? '' : ' <span class="muted small">extra</span>'}</td>
      <td>${esc(w.pt || '—')}</td>
      <td class="ex">${esc(w.example || '')}</td>
      <td data-l="Usos">${w.uses}</td>
      <td data-l="Caixa">${w.box ? `<span class="box-dots ${w.due ? 'due' : ''}" title="${w.box === 5 ? 'aprendida' : `caixa ${w.box}${w.due ? ' · vencida' : ''}`}">${[1, 2, 3, 4, 5].map((b) => `<i class="${b <= w.box ? 'f' : ''}"></i>`).join('')}</span>` : '<span class="muted">—</span>'}</td>
      <td><div class="row-actions">
        <button data-act="say" title="Ouvir">🔊</button>
        ${extLinks(w.it)}
        <button data-act="edit" title="Editar">✎</button>
      </div></td>
    </tr>`).join('');
}
$('#wordRows').addEventListener('click', async (e) => {
  const tr = e.target.closest('tr');
  const say = e.target.closest('[data-say]')?.dataset.say;
  if (say) return speak(say);
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'say') speak($('.it', tr).textContent);
  if (act === 'edit') editWordModal(vocab.find((w) => w.id == tr.dataset.id));
});
let searchT;
$('#vocabSearch').addEventListener('input', () => { clearTimeout(searchT); searchT = setTimeout(() => loadVocab().catch((e) => toast(e.message)), 200); });
$('#vocabFilter').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  $$('#vocabFilter button').forEach((x) => x.classList.toggle('on', x === b));
  vocabFilter = b.dataset.f; loadVocab();
});
$('#btnAddWord').onclick = () => editWordModal(null);

function editWordModal(w) {
  openModal(`<h2>${w ? 'Editar palavra' : 'Nova palavra'}</h2>
    <form id="wordForm" style="display:flex;flex-direction:column;gap:10px">
      <label class="field">Italiano <input class="input" name="it" required value="${esc(w?.it || '')}"></label>
      <label class="field">Português <input class="input" name="pt" value="${esc(w?.pt || '')}"></label>
      <label class="field">Exemplo <input class="input" name="example" value="${esc(w?.example || '')}"></label>
      ${w ? `<label class="field">Caixa do flashcard
        <select class="input" name="box"><option value="">sem cartão</option>${[1, 2, 3, 4, 5].map((b) => `<option ${w.box === b ? 'selected' : ''} value="${b}">${b === 5 ? '5 · aprendida' : b}</option>`).join('')}</select></label>`
      : `<label class="row" style="align-items:center;gap:8px"><input type="checkbox" name="counted"> Já sei usar (conta no contador). Sem marcar, vira flashcard.</label>`}
      <div class="row" style="justify-content:space-between">
        ${w ? '<button type="button" class="btn danger" id="btnDelWord">Excluir</button>' : '<span></span>'}
        <div class="row"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Salvar</button></div>
      </div>
    </form>`);
  $('#wordForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
    if (w) await api(`/api/words/${w.id}`, { method: 'PATCH', body: { ...f, box: f.box ? Number(f.box) : null } });
    else await api('/api/words', { body: { ...f, counted: !!f.counted } });
    } catch (err) { return toast(err.message); }
    closeModal(); loadVocab(); refreshStats();
  };
  $('#btnDelWord')?.addEventListener('click', async () => {
    if (!confirm(`Excluir “${w.it}”?`)) return;
    await api(`/api/words/${w.id}`, { method: 'DELETE' });
    closeModal(); loadVocab(); refreshStats();
  });
}

// ---------- AJUSTES ----------
async function loadSettings() {
  const adj = await api('/api/adjustments');
  renderAdj(adj);
  renderVoiceSettings();
  const s = await api('/api/settings');
  renderProvider(s);
  $('#optCartoes').checked = cartoesNaAula();
  $('#metaNovas').value = s.metas.novas; $('#metaCartoes').value = s.metas.cartoes;
}
const NOMES = { haiku: 'Haiku (mais rápido)', sonnet: 'Sonnet', opus: 'Opus', fable: 'Fable',
  low: 'Baixo', medium: 'Médio', high: 'Alto', xhigh: 'Muito alto', max: 'Máximo' };
function renderProvider(s) {
  const opcoes = (lista, atual) => [...new Set([...lista, atual])] // o .env pode trazer um nome completo
    .map((v) => `<option value="${esc(v)}" ${v === atual ? 'selected' : ''}>${esc(NOMES[v] ?? v)}</option>`).join('');
  $('#claudeOpts').hidden = s.provider !== 'claude';
  $('#claudeModel').innerHTML = opcoes(s.claude.models, s.claude.model);
  $('#claudeEffort').innerHTML = opcoes(s.claude.efforts, s.claude.effort);
  $$('#providerSeg button').forEach((b) => b.classList.toggle('on', b.dataset.p === s.provider));
  $('#providerInfo').innerHTML = s.provider === 'claude'
    ? 'Claude Code pela sua assinatura, uma sessão por aula. A troca vale já na próxima mensagem. Mais esforço deixa a resposta mais lenta e gasta mais do seu limite.'
    : s.openrouter.configured
      ? `OpenRouter · ${esc(s.openrouter.model)}. Cobrado por token na sua conta do OpenRouter.`
      : '⚠ Falta a chave: troque <code>CHAVE_AQUI</code> por ela em <code>OPENROUTER_API_KEY</code> no arquivo <code>.env</code> e reinicie o <code>npm start</code>.';
}
$('#providerSeg').addEventListener('click', async (e) => {
  const p = e.target.closest('[data-p]')?.dataset.p;
  if (p) { renderProvider(await api('/api/settings', { body: { provider: p } })); toast(`Tutor: ${p === 'claude' ? 'Claude' : 'OpenRouter'}`); }
});
for (const [id, campo] of [['#claudeModel', 'model'], ['#claudeEffort', 'effort']]) {
  $(id).onchange = async (e) => {
    try { renderProvider(await api('/api/settings', { body: { [campo]: e.target.value } })); toast('Salvo: vale na próxima mensagem'); } catch (err) { toast(err.message); }
  };
}
$('#optCartoes').onchange = (e) => { localStorage.cartoesNaAula = e.target.checked ? 'sim' : 'nao'; };
for (const [id, k] of [['#metaNovas', 'novas'], ['#metaCartoes', 'cartoes']]) {
  $(id).onchange = async (e) => {
    if (e.target.value === '' || !e.target.reportValidity()) return;
    try { await api('/api/settings', { body: { metas: { [k]: Number(e.target.value) } } }); metaCompleta = null; await refreshStats(); toast('Meta salva'); } catch (err) { toast(err.message); }
  };
}
function renderAdj(adj) {
  $('#adjList').innerHTML = adj.length
    ? adj.map((a) => `<li>${esc(a.text)}<button data-id="${a.id}" title="Remover">×</button></li>`).join('')
    : '<li class="muted">Nenhum ajuste. O tutor cria quando você pede algo diferente.</li>';
}
$('#adjList').addEventListener('click', async (e) => {
  const id = e.target.closest('[data-id]')?.dataset.id;
  if (id) renderAdj(await api(`/api/adjustments/${id}`, { method: 'DELETE' }));
});
$('#adjForm').onsubmit = async (e) => {
  e.preventDefault();
  renderAdj(await api('/api/adjustments', { body: { text: $('#adjInput').value } }));
  $('#adjInput').value = '';
};
function renderVoiceSettings() {
  const sel = $('#voiceSel');
  const its = voice.italian;
  const doNavegador = !its.length ? null : voice.servidor ? its.find((v) => v.voiceURI === localStorage.voice) : voice.pick();
  sel.innerHTML = (voice.servidor ? '<option value="servidor">Paola (neste computador)</option>' : '')
    + its.map((v) => `<option value="${esc(v.voiceURI)}" ${doNavegador === v ? 'selected' : ''}>${esc(v.name)} (navegador)</option>`).join('')
    || '<option>nenhuma voz italiana encontrada</option>';
  $('#voiceWarn').textContent = voice.servidor ? 'A voz e o ditado rodam no seu computador: nada do que você fala é enviado para fora.'
    : `Voz do computador indisponível: instale o uv e rode “npm run voz”.${its.length ? '' : ' Sem ela, os botões 🔊 abrem o Google Tradutor.'}`;
  $('#rate').value = voice.rate;
  $('#rateVal').textContent = `${voice.rate}×`;
}
$('#voiceSel').onchange = (e) => { localStorage.voice = e.target.value; };
$('#rate').oninput = (e) => { voice.rate = e.target.value; $('#rateVal').textContent = `${e.target.value}×`; };
$('#btnTestVoice').onclick = () => speak('Buongiorno, come stai?');
let teste = null;
$('#btnTestMic').onclick = () => {
  if (teste) return teste.stop();
  $('#micResult').textContent = 'Fale uma frase em italiano…';
  teste = listen((t) => { $('#micResult').textContent = `Ouvi: “${t}”`; }, $('#btnTestMic'));
  if (!teste) $('#micResult').textContent = '';
  teste?.addEventListener('transcrevendo', () => { $('#micResult').textContent = 'Transcrevendo…'; });
  teste?.addEventListener('end', () => { teste = null; if (/^(Fale|Transcrevendo)/.test($('#micResult').textContent)) $('#micResult').textContent = ''; });
};
$('#btnImport').onclick = async () => {
  const r = await api('/api/import', { body: { text: $('#importText').value } });
  toast(`Importado: ${r.palavras} palavras, ${r.ajustes} ajustes`);
  $('#importText').value = '';
  loadSettings(); refreshStats();
};

onVoices(renderVoiceSettings);

// ---------- modal ----------
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
$('#modal').addEventListener('close', () => { $('#modalBody').onclick = null; });

// ---------- login (só quando o servidor tem senha) ----------
const login = $('#login');
addEventListener('precisa-login', () => { if (!login.open) login.showModal(); });
login.addEventListener('cancel', (e) => e.preventDefault());
$('#showPass').onchange = (e) => { $('#current-password').type = e.target.checked ? 'text' : 'password'; };
$('#loginForm').onsubmit = async (e) => {
  e.preventDefault();
  $('#loginErr').textContent = '';
  try {
    await api('/api/login', { body: { senha: $('#current-password').value } });
    location.reload();
  } catch (err) { $('#loginErr').textContent = err.message; }
};

// ---------- roteador ----------
const views = { aula: loadLesson, painel: loadDashboard, vocabulario: loadVocabView, flashcards: () => loadFlashcards(refreshStats), historias: loadHistorias, ajustes: loadSettings };
function route() {
  const v = location.hash.slice(1) in views ? location.hash.slice(1) : 'aula';
  $$('.view').forEach((s) => s.classList.toggle('on', s.id === `view-${v}`));
  $$('nav a').forEach((a) => {
    a.classList.toggle('on', a.dataset.view === v);
    if (a.dataset.view === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  hidePop();
  views[v]().catch((e) => { if (!login.open) toast(e.message); });
}
addEventListener('hashchange', route);
route();
renderSituacoes().catch(() => {});

// guarda os cartões no aparelho e manda o que foi respondido sem rede
const syncCards = () => baixarCartoes().then(refreshStats, () => {});
addEventListener('online', syncCards);
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncCards(); });
if (location.hash === '#flashcards') refreshStats(); else syncCards();

navigator.serviceWorker?.register('/sw.js').catch(() => {}); // só existe em HTTPS ou localhost
