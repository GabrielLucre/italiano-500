// Interface do Italiano 500. Todo estado vem da API (banco SQLite).
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('on'), 2600);
}

// ---------- links externos ----------
const links = {
  forvo: (w) => `https://pt.forvo.com/word/${enc(w)}/#it`,
  gt: (w) => `https://translate.google.com/?sl=it&tl=pt&text=${enc(w)}&op=translate`,
  wr: (w) => `https://www.wordreference.com/iten/${enc(w)}`,
  rev: (w) => `https://context.reverso.net/traducao/italiano-portugues/${enc(w)}`,
  gpt: (prompt) => `https://chatgpt.com/?q=${enc(prompt)}`,
};
const extLinks = (w) => `
  <a href="${links.forvo(w)}" target="_blank" rel="noopener" title="Pronúncia no Forvo">Forvo</a>
  <a href="${links.gt(w)}" target="_blank" rel="noopener" title="Google Tradutor">Tradutor</a>
  <a href="${links.rev(w)}" target="_blank" rel="noopener" title="Exemplos no Reverso">Reverso</a>`;

// ---------- voz (Web Speech API) ----------
const voice = {
  list: [],
  get rate() { return Number(localStorage.rate || 0.85); },
  set rate(v) { localStorage.rate = v; },
  pick() {
    const its = this.list.filter((v) => v.lang?.toLowerCase().startsWith('it'));
    return its.find((v) => v.voiceURI === localStorage.voice) || its.find((v) => /google|natural|neural/i.test(v.name)) || its[0];
  },
};
function loadVoices() { voice.list = speechSynthesis?.getVoices() ?? []; renderVoiceSettings(); }
if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }

const speakable = (t) => t
  .replace(/```[\s\S]*?```/g, '')
  .replace(/\([^)]*\)/g, '')          // traduções entre parênteses
  .replace(/^✏️.*$/m, '')             // linha de correção
  .replace(/[*_#`>]/g, '')
  .replace(/\p{Extended_Pictographic}/gu, '')
  .trim();

function speak(text, slow = false) {
  if (!('speechSynthesis' in window)) return window.open(links.gt(text), '_blank');
  const v = voice.pick();
  if (!v) { toast('Sem voz italiana no navegador: abrindo o Google Tradutor'); return window.open(links.gt(text), '_blank'); }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = v; u.lang = v.lang; u.rate = slow ? voice.rate * 0.65 : voice.rate;
  speechSynthesis.speak(u);
}

// ---------- reconhecimento de voz ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function listen(onText, btn) {
  if (!SR) { toast('Ditado não suportado neste navegador (use Chrome ou Edge)'); return; }
  const r = new SR();
  r.lang = 'it-IT'; r.interimResults = true; r.continuous = false;
  btn?.classList.add('rec');
  r.onresult = (e) => onText([...e.results].map((x) => x[0].transcript).join(''), e.results[e.results.length - 1].isFinal);
  r.onerror = (e) => toast(`Microfone: ${e.error}`);
  r.onend = () => btn?.classList.remove('rec');
  r.start();
  return r;
}

// ---------- gravação da própria voz ----------
async function recordAndPlay(btn) {
  if (btn.dataset.rec) return btn._rec.stop();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const rec = new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      delete btn.dataset.rec; btn.textContent = '🎙 Gravar minha voz'; btn.classList.remove('bad');
      new Audio(URL.createObjectURL(new Blob(chunks))).play();
    };
    rec.start();
    btn._rec = rec; btn.dataset.rec = 1; btn.textContent = '⏹ Parar e ouvir'; btn.classList.add('bad');
    setTimeout(() => rec.state === 'recording' && rec.stop(), 8000);
  } catch { toast('Não consegui acessar o microfone'); }
}

// ---------- roteiro para o ChatGPT voz ----------
async function openGptVoice(focus) {
  const s = await api('/api/state');
  const recent = s.conhecidas.slice(0, 60).join(', ');
  const prompt = focus
    ? `Quero treinar a pronúncia desta frase em italiano: "${focus}". Vou repeti-la por voz; corrija minha pronúncia som por som, em português, e peça para eu repetir até ficar bom. Depois faça 2 perguntas simples usando as mesmas palavras.`
    : `Ciao! Sou brasileiro e estou aprendendo italiano pelo método das 500 palavras (já uso ${s.total}). Vamos conversar por voz.
Regras: fale devagar, frases curtas, quase só palavras muito frequentes. ${recent ? `Palavras que já conheço: ${recent}.` : ''}
${s.caixas_1_2.length ? `Quero praticar especialmente: ${s.caixas_1_2.join(', ')}.` : ''}
Quando eu pronunciar algo errado, me diga em português como soa e peça para eu repetir. Termine cada fala com uma pergunta.
${s.tema ? `Tema: ${s.tema}. ` : ''}Comece me perguntando algo simples.`;
  await navigator.clipboard?.writeText(prompt).catch(() => {});
  window.open(links.gpt(prompt), '_blank');
  toast('Roteiro copiado. No ChatGPT, toque no ícone de voz 🎧');
}

// ---------- popover ao selecionar palavra ----------
const pop = $('#pop');
let popWord = '';
function showPop(word, x, y) {
  popWord = word.trim().replace(/^[^\p{L}]+|[^\p{L}' ]+$/gu, '');
  if (!popWord || popWord.length > 60) return hidePop();
  $('#popWord').textContent = popWord;
  pop.querySelector('[data-a=forvo]').href = links.forvo(popWord.toLowerCase());
  pop.querySelector('[data-a=gt]').href = links.gt(popWord);
  pop.querySelector('[data-a=wr]').href = links.wr(popWord.toLowerCase());
  pop.querySelector('[data-a=rev]').href = links.rev(popWord.toLowerCase());
  pop.hidden = false;
  const r = pop.getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(x - r.width / 2, innerWidth - r.width - 8))}px`;
  pop.style.top = `${Math.max(8, y - r.height - 12)}px`;
}
const hidePop = () => { pop.hidden = true; };
document.addEventListener('mouseup', (e) => {
  if (pop.contains(e.target)) return;
  setTimeout(() => {
    const sel = getSelection();
    const text = sel?.toString();
    if (!text?.trim() || !e.target.closest?.('.bubble, .fc-face, .words .ex')) return hidePop();
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    showPop(text, rect.left + rect.width / 2, rect.top);
  }, 10);
});
document.addEventListener('scroll', hidePop, true);
pop.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-a]')?.dataset.a;
  if (a === 'speak') speak(popWord);
  if (a === 'slow') speak(popWord, true);
  if (a === 'card') {
    const pt = prompt(`Tradução de "${popWord}" (opcional):`) ?? '';
    await api('/api/words', { body: { it: popWord, pt, card: true } });
    toast(`“${popWord}” foi para a caixa 1`);
    refreshStats(); hidePop();
  }
});

// ---------- formatação das mensagens do tutor ----------
function formatTutor(text) {
  return esc(text)
    .replace(/^✏️\s*(.+)$/m, '<span class="fix">✏️ $1</span>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(?<!\*)\*(?!\*)(.+?)\*/g, '<em>$1</em>')
    .replace(/\(([^)]{1,60})\)/g, '<span class="tr">($1)</span>')
    .replace(/<\/span>\n/, '</span>');
}

function metaChips(meta) {
  if (!meta) return '';
  const c = [];
  if (meta.novas?.length) c.push(`<span class="chip new">+${meta.novas.length} ${meta.novas.map(esc).join(', ')}</span>`);
  if (meta.usadas?.length) c.push(`<span class="chip">↻ ${meta.usadas.map(esc).join(', ')}</span>`);
  for (const w of meta.cards || []) c.push(`<span class="chip card">🗂 ${esc(w)}</span>`);
  for (const r of meta.revisoes || []) c.push(`<span class="chip ${r.ok ? 'ok' : 'card'}">${r.ok ? '✓' : '✗'} ${esc(r.it)} → c${r.box}</span>`);
  for (const a of meta.ajustes || []) c.push(`<span class="chip adj">⚙ ${esc(a)}</span>`);
  if (meta.db_ok === false) c.push('<span class="chip card" title="O modelo não mandou o bloco de registro: nada desta resposta foi gravado no banco. Reenvie ou use os botões + card.">⚠ não gravou no banco</span>');
  if (meta.total != null) c.push(`<span class="chip" title="${esc(usageTitle(meta))}">📊 ${meta.total}/500</span>`);
  return c.join('');
}

function usageTitle(meta) {
  const u = meta.uso;
  if (!u) return '';
  const usd = u.usd != null ? ` · ~US$ ${u.usd.toFixed(4)}` : '';
  return `${meta.provider || ''}${meta.sessao && meta.sessao !== 'nenhuma' ? ` (sessão ${meta.sessao})` : ''} · entrada ${u.entrada} · cache ${u.cache_lido} lido / ${u.cache_gravado} gravado · saída ${u.saida}${usd}`;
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
  if (m.role === 'user') {
    el.innerHTML = `<div class="bubble">${esc(m.content)}</div>`;
  } else {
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
      const say = speakable(m.content);
      if (t === 'speak') speak(say);
      if (t === 'slow') speak(say, true);
      if (t === 'copy') navigator.clipboard.writeText(m.content).then(() => toast('Copiado'));
      if (t === 'gpt') openGptVoice(say);
    });
  }
  return el;
}

// ---------- AULA ----------
const chatEl = $('#chat');
let busy = false;

async function loadLesson() {
  const { lesson, messages } = await api('/api/lesson');
  $$('.msg, .typing-wrap, .err', chatEl).forEach((n) => n.remove());
  $('#chatEmpty').hidden = !!lesson;
  $('#composer').hidden = !lesson;
  $('#btnEnd').hidden = !lesson;
  $('#lessonTitle').textContent = lesson ? `Aula ${lesson.id}` : 'Nova aula';
  $('#lessonSub').textContent = lesson?.topic ? `Tema: ${lesson.topic}` : 'Converse em italiano. Pode misturar português quando faltar palavra.';
  messages.forEach((m) => chatEl.append(messageEl(m)));
  const novas = messages.flatMap((m) => m.meta?.novas || []);
  $('#lessonNew').innerHTML = novas.length
    ? novas.map((w) => `<button class="chip new" data-w="${esc(w)}">${esc(w)}</button>`).join('')
    : '<span class="muted small">Nenhuma palavra nova ainda.</span>';
  const s = await api('/api/state');
  $('#lessonBoxes').innerHTML = s.caixas_1_2.length
    ? s.caixas_1_2.map((w) => `<button class="chip card" data-w="${esc(w)}">${esc(w)}</button>`).join('')
    : '<span class="muted small">Nada ainda.</span>';
  $('#lessonAdj').innerHTML = s.ajustes.length ? s.ajustes.map((a) => `<li>${esc(a)}</li>`).join('') : '<li class="muted">Nenhum.</li>';
  scrollChat();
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

async function send(text) {
  if (busy || !text.trim()) return;
  busy = true; $('#btnSend').disabled = true;
  $('.err', chatEl)?.remove();
  chatEl.append(messageEl({ role: 'user', content: text }));
  $('#input').value = ''; autosize();
  typing(true);
  try {
    const r = await api('/api/chat', { body: { text } });
    typing(false);
    chatEl.append(messageEl({ role: 'tutor', content: r.text, meta: r.meta }));
    if (r.meta?.novas?.length) celebrate(r.meta.novas.length);
    loadLessonSide();
    refreshStats();
  } catch (e) {
    typing(false);
    $$('.msg.user', chatEl).pop()?.remove();
    $('#input').value = text;
    chatEl.insertAdjacentHTML('beforeend', `<p class="err">⚠️ ${esc(e.message)} — sua mensagem voltou para a caixa de texto.</p>`);
  } finally {
    busy = false; $('#btnSend').disabled = false; scrollChat(); $('#input').focus();
  }
}
async function loadLessonSide() {
  const { messages } = await api('/api/lesson');
  const novas = messages.flatMap((m) => m.meta?.novas || []);
  if (novas.length) $('#lessonNew').innerHTML = novas.map((w) => `<button class="chip new" data-w="${esc(w)}">${esc(w)}</button>`).join('');
}
function celebrate(n) {
  const b = $('#miniTotal');
  b.classList.remove('celebrate'); void b.offsetWidth; b.classList.add('celebrate');
  toast(`+${n} ${n === 1 ? 'palavra nova' : 'palavras novas'}! Bravo!`);
}

$('#btnStart').onclick = async () => {
  const btn = $('#btnStart');
  btn.disabled = true; btn.textContent = 'Preparando a aula…';
  try {
    await api('/api/lesson/start', { body: { topic: $('#topicInput').value } });
    await loadLesson();
    refreshStats();
  } catch (e) { toast(e.message); }
  btn.disabled = false; btn.textContent = 'Começar aula';
};
$('#btnEnd').onclick = async () => {
  const s = await api('/api/lesson/end', { method: 'POST', body: {} });
  if (s) showLessonModal(s.id);
  loadLesson(); refreshStats();
};
$('#btnGpt').onclick = () => openGptVoice();
$('#form').onsubmit = (e) => { e.preventDefault(); send($('#input').value); };
$('#input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send($('#input').value); }
});
const autosize = () => { const i = $('#input'); i.style.height = 'auto'; i.style.height = `${Math.min(i.scrollHeight, 180)}px`; };
$('#input').addEventListener('input', autosize);
$$('.quick [data-cmd]').forEach((b) => (b.onclick = () => send(b.dataset.cmd)));
let rec;
$('#btnMic').onclick = () => {
  if (rec) { rec.stop(); rec = null; return; }
  const base = $('#input').value ? `${$('#input').value} ` : '';
  rec = listen((t) => { $('#input').value = base + t; autosize(); }, $('#btnMic'));
  if (rec) rec.addEventListener('end', () => { rec = null; });
};

// ---------- PAINEL ----------
async function refreshStats() {
  const s = await api('/api/stats');
  const pct = Math.min(s.total / s.goal, 1);
  $('#miniTotal').textContent = s.total;
  $('#miniBar').style.width = `${pct * 100}%`;
  $('#miniToday').textContent = `+${s.today} hoje`;
  $('#miniStreak').textContent = `🔥 ${s.streak} ${s.streak === 1 ? 'dia' : 'dias'}`;
  $('#dueBadge').hidden = !s.due;
  $('#dueBadge').textContent = s.due;
  return s;
}

async function loadDashboard() {
  const s = await refreshStats();
  $('#heroTotal').textContent = s.total;
  $('#ring').style.strokeDashoffset = 326.7 * (1 - Math.min(s.total / s.goal, 1));
  const left = s.goal - s.total;
  $('#heroMsg').textContent = left > 0 ? `faltam ${left} para a conversa básica` : 'meta atingida — hora da gramática!';
  $('#stToday').textContent = s.today;
  $('#stStreak').textContent = s.streak;
  $('#stLessons').textContent = s.lessons;
  $('#stDue').textContent = s.due;

  // barras: últimos 30 dias
  const map = Object.fromEntries(s.perDay.map((d) => [d.day, d]));
  const days = [...Array(30)].map((_, i) => {
    const d = new Date(); d.setDate(d.getDate() - 29 + i);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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

async function showLessonModal(id) {
  const l = await api(`/api/lessons/${id}`);
  openModal(`<h2>Aula ${l.id}${l.topic ? ` · ${esc(l.topic)}` : ''}</h2>
    <div class="chips">${l.novas.length ? l.novas.map((w) => `<span class="chip new">${esc(w.it)}${w.pt ? ` · ${esc(w.pt)}` : ''}</span>`).join('') : '<span class="muted">Nenhuma palavra nova.</span>'}</div>
    ${l.cards.length ? `<div class="chips">${l.cards.map((w) => `<span class="chip card">🗂 ${esc(w.it)}</span>`).join('')}</div>` : ''}
    ${(() => { const u = lessonUsage(l.messages); return u.tokens ? `<p class="muted small">Uso do modelo nesta aula: ${u.tokens.toLocaleString('pt-BR')} tokens · ~US$ ${u.usd.toFixed(3)} (valor de tabela; no Claude sai da assinatura)</p>` : ''; })()}
    <div class="modal-chat"></div>
    <div class="row" style="justify-content:flex-end"><button class="btn" data-close>Fechar</button></div>`);
  const box = $('#modalBody .modal-chat');
  l.messages.forEach((m) => box.append(messageEl(m)));
}

// ---------- VOCABULÁRIO ----------
let vocabFilter = 'all';
async function loadVocab() {
  const words = await api(`/api/words?q=${enc($('#vocabSearch').value)}&filter=${vocabFilter}`);
  const s = await api('/api/stats');
  $('#vocabSub').textContent = `${s.total} palavras ativas · ${Object.values(s.boxes).reduce((a, b) => a + b, 0)} com flashcard`;
  $('#vocabEmpty').hidden = words.length > 0;
  $('#wordRows').innerHTML = words.map((w) => `
    <tr data-id="${w.id}">
      <td><span class="it" data-say="${esc(w.it)}" title="Ouvir">${esc(w.it)}</span>${w.counted ? '' : ' <span class="muted small">(ainda não usou)</span>'}</td>
      <td>${esc(w.pt || '—')}</td>
      <td class="ex">${esc(w.example || '')}</td>
      <td>${w.uses}</td>
      <td>${w.box ? `<span class="box-dots ${w.due ? 'due' : ''}" title="${w.box === 5 ? 'aprendida' : `caixa ${w.box}${w.due ? ' · vencida' : ''}`}">${[1, 2, 3, 4, 5].map((b) => `<i class="${b <= w.box ? 'f' : ''}"></i>`).join('')}</span>` : '<span class="muted">—</span>'}</td>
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
  if (act === 'edit') editWordModal((await api(`/api/words?q=${enc($('.it', tr).textContent)}`)).find((w) => w.id == tr.dataset.id));
});
let searchT;
$('#vocabSearch').addEventListener('input', () => { clearTimeout(searchT); searchT = setTimeout(loadVocab, 200); });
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
    if (w) await api(`/api/words/${w.id}`, { method: 'PATCH', body: { ...f, box: f.box ? Number(f.box) : null } });
    else await api('/api/words', { body: { ...f, counted: !!f.counted } });
    closeModal(); loadVocab(); refreshStats();
  };
  $('#btnDelWord')?.addEventListener('click', async () => {
    if (!confirm(`Excluir “${w.it}”?`)) return;
    await api(`/api/words/${w.id}`, { method: 'DELETE' });
    closeModal(); loadVocab(); refreshStats();
  });
}

// ---------- FLASHCARDS ----------
let fcQueue = [], fcIdx = 0, fcScore = { ok: 0, no: 0 };
async function loadFlashcards() {
  fcQueue = await api('/api/review'); fcIdx = 0; fcScore = { ok: 0, no: 0 };
  renderCard();
}
function renderCard() {
  const stage = $('#fcStage');
  const w = fcQueue[fcIdx];
  $('#fcSub').textContent = fcQueue.length ? `${Math.min(fcIdx + 1, fcQueue.length)} de ${fcQueue.length} para hoje · caixa 1 todo dia, 2 a cada 2 dias, 3 a cada 4, 4 a cada 8` : 'Caixa 1 todo dia, 2 a cada 2 dias, 3 a cada 4, 4 a cada 8. Caixa 5 = aprendida.';
  if (!w) {
    stage.innerHTML = `<div class="fc-done card"><div class="empty-art">${fcQueue.length ? 'Perfetto!' : 'Tutto fatto'}</div>
      <p class="muted">${fcQueue.length ? `Você acertou ${fcScore.ok} de ${fcQueue.length}.` : 'Nenhum cartão vencido agora. Os erros da aula viram cartões automaticamente.'}</p>
      <a class="btn primary" href="#aula">Ir para a aula</a></div>`;
    refreshStats();
    return;
  }
  stage.innerHTML = `
    <div class="fc-progress bar"><div style="width:${(fcIdx / fcQueue.length) * 100}%"></div></div>
    <div class="fc" id="fc"><div class="fc-inner">
      <div class="fc-face">
        <span class="fc-label">Como se diz em italiano?</span>
        <div class="fc-pt">${esc(w.pt || '(sem tradução)')}</div>
        ${w.example ? `<p class="fc-ex muted">dica: ${esc(w.example.replace(new RegExp(w.it.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '____'))}</p>` : ''}
        <span class="muted small">clique ou espaço para virar</span>
      </div>
      <div class="fc-face fc-back">
        <span class="fc-box chip">caixa ${w.box}</span>
        <span class="fc-label">${esc(w.pt || '')}</span>
        <div class="fc-word">${esc(w.it)}</div>
        ${w.example ? `<p class="fc-ex">“${esc(w.example)}”</p>` : ''}
        <p class="verdict" id="verdict"></p>
        <div class="fc-tools" onclick="event.stopPropagation()">
          <button class="btn ghost" data-fc="say">🔊 Ouvir</button>
          <button class="btn ghost" data-fc="slow">🐢 Devagar</button>
          <button class="btn ghost" data-fc="rec">🎙 Gravar minha voz</button>
          ${extLinks(w.it).replace(/<a /g, '<a class="btn ghost" ')}
        </div>
      </div>
    </div></div>
    <form class="fc-answer" id="fcForm">
      <button type="button" class="icon-btn" id="fcMic" title="Responder falando"><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>
      <input class="input" id="fcInput" placeholder="Digite ou fale a resposta (opcional) e Enter" autocomplete="off">
    </form>
    <div class="fc-btns">
      <button class="btn bad" data-fc="no">Errei <span class="kbd">1</span></button>
      <button class="btn good" data-fc="ok">Acertei <span class="kbd">2</span></button>
    </div>`;
  $('#fc').onclick = () => flip();
  $('#fcForm').onsubmit = (e) => { e.preventDefault(); check($('#fcInput').value); };
  $('#fcMic').onclick = () => listen((t, fin) => { $('#fcInput').value = t; if (fin) check(t); }, $('#fcMic'));
  stage.onclick = (e) => {
    const a = e.target.closest('[data-fc]')?.dataset.fc;
    if (a === 'say') speak(w.it);
    if (a === 'slow') speak(w.it, true);
    if (a === 'rec') recordAndPlay(e.target.closest('button'));
    if (a === 'ok' || a === 'no') answer(a === 'ok');
  };
  $('#fcInput').focus();
}
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z' ]/g, '').trim();
function flip(force) {
  const fc = $('#fc'); if (!fc) return;
  const on = force ?? !fc.classList.contains('flip');
  fc.classList.toggle('flip', on);
  if (on) speak(fcQueue[fcIdx].it);
}
function check(ans) {
  if (!ans.trim()) return flip(true);
  const w = fcQueue[fcIdx];
  const ok = norm(ans) === norm(w.it);
  flip(true);
  const v = $('#verdict');
  v.className = `verdict ${ok ? 'ok' : 'no'}`;
  v.textContent = ok ? '✓ Certo!' : `Você respondeu: “${ans}”`;
}
async function answer(ok) {
  const w = fcQueue[fcIdx];
  await api('/api/review', { body: { it: w.it, ok } });
  fcScore[ok ? 'ok' : 'no']++;
  fcIdx++;
  renderCard();
}
document.addEventListener('keydown', (e) => {
  if (location.hash !== '#flashcards' || !fcQueue[fcIdx] || $('#modal').open) return;
  const typingInInput = document.activeElement?.id === 'fcInput' && $('#fcInput').value;
  if (e.key === ' ' && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); flip(); }
  if (!typingInInput && $('#fc')?.classList.contains('flip')) {
    if (e.key === '1') { e.preventDefault(); answer(false); }
    if (e.key === '2') { e.preventDefault(); answer(true); }
  }
});

// ---------- AJUSTES ----------
async function loadSettings() {
  const adj = await api('/api/adjustments');
  renderAdj(adj);
  renderVoiceSettings();
  renderProvider(await api('/api/settings'));
}
function renderProvider(s) {
  $$('#providerSeg button').forEach((b) => b.classList.toggle('on', b.dataset.p === s.provider));
  $('#providerInfo').innerHTML = s.provider === 'claude'
    ? `Claude Code pela sua assinatura (modelo: ${esc(s.claude.model)}). Uma sessão por aula.`
    : s.openrouter.configured
      ? `OpenRouter · ${esc(s.openrouter.model)}. Cobrado por token na sua conta do OpenRouter.`
      : '⚠ Falta a chave: troque <code>CHAVE_AQUI</code> por ela em <code>OPENROUTER_API_KEY</code> no arquivo <code>.env</code> e reinicie o <code>npm start</code>.';
}
$('#providerSeg').addEventListener('click', async (e) => {
  const p = e.target.closest('[data-p]')?.dataset.p;
  if (p) { renderProvider(await api('/api/settings', { body: { provider: p } })); toast(`Tutor: ${p === 'claude' ? 'Claude' : 'OpenRouter'}`); }
});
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
  const its = voice.list.filter((v) => v.lang?.toLowerCase().startsWith('it'));
  sel.innerHTML = its.map((v) => `<option value="${esc(v.voiceURI)}" ${voice.pick() === v ? 'selected' : ''}>${esc(v.name)} (${v.lang})</option>`).join('') || '<option>nenhuma voz italiana encontrada</option>';
  $('#voiceWarn').textContent = its.length ? '' : 'Seu navegador não tem voz italiana. Os botões 🔊 vão abrir o Google Tradutor. No Chrome as vozes “Google italiano” vêm prontas.';
  $('#rate').value = voice.rate;
  $('#rateVal').textContent = `${voice.rate}×`;
}
$('#voiceSel').onchange = (e) => { localStorage.voice = e.target.value; };
$('#rate').oninput = (e) => { voice.rate = e.target.value; $('#rateVal').textContent = `${e.target.value}×`; };
$('#btnTestVoice').onclick = () => speak('Buongiorno, come stai?');
$('#btnImport').onclick = async () => {
  const r = await api('/api/import', { body: { text: $('#importText').value } });
  toast(`Importado: ${r.palavras} palavras, ${r.ajustes} ajustes`);
  $('#importText').value = '';
  loadSettings(); refreshStats();
};

// ---------- modal ----------
function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').showModal(); }
function closeModal() { $('#modal').close(); }
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });

// ---------- roteador ----------
const views = { aula: loadLesson, painel: loadDashboard, vocabulario: loadVocab, flashcards: loadFlashcards, ajustes: loadSettings };
function route() {
  const v = location.hash.slice(1) in views ? location.hash.slice(1) : 'aula';
  $$('.view').forEach((s) => s.classList.toggle('on', s.id === `view-${v}`));
  $$('nav a').forEach((a) => a.classList.toggle('on', a.dataset.view === v));
  hidePop();
  views[v]().catch((e) => toast(e.message));
}
addEventListener('hashchange', route);
route();
refreshStats();
