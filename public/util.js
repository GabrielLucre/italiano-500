// Utilitários compartilhados da interface.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const enc = encodeURIComponent;

export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('on'), 2600);
}

// ---------- API ----------
/** Erro de rede (servidor fora de alcance), diferente de um erro que o servidor respondeu. */
export class OfflineError extends Error {
  constructor() { super('Sem conexão com o computador onde o app roda'); }
}
const setOffline = (off) => document.body.classList.toggle('offline', off);

async function request(path, { method, body, timeout } = {}) {
  const json = body && !(body instanceof Blob); // Blob vai como está, com o próprio tipo
  let res;
  try {
    res = await fetch(path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: json ? { 'content-type': 'application/json' } : {},
      body: json ? JSON.stringify(body) : body,
      signal: timeout ? AbortSignal.timeout(timeout) : undefined,
    });
  } catch { setOffline(true); throw new OfflineError(); }
  setOffline(false);
  if (res.ok) return res;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.login) dispatchEvent(new Event('precisa-login'));
  throw new Error(data.error || res.statusText);
}

export const apiBlob = async (path, body) => (await request(path, { body })).blob();
export const api = async (path, opts) => (await request(path, { timeout: 8000, ...opts })).json();

/** Turno do tutor ao vivo: onText(texto acumulado) a cada pedaço; devolve a resposta final. */
export async function apiTurn(path, body, onText) {
  const res = await request(path, { body });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let rest = '', text = '', final = null;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (rest + decoder.decode(value, { stream: true })).split('\n');
      rest = lines.pop();
      for (const l of lines) {
        const ev = JSON.parse(l);
        if (ev.tipo === 'texto') onText(text += ev.texto);
        if (ev.tipo === 'reinicio') onText(text = '');
        if (ev.tipo === 'erro') throw new Error(ev.erro);
        if (ev.tipo === 'fim') final = ev;
      }
    }
  } catch (e) {
    if (e instanceof TypeError) throw new OfflineError(); // a conexão caiu no meio
    throw e;
  }
  if (!final) throw new OfflineError();
  return final;
}

// ---------- links externos ----------
export const links = {
  forvo: (w) => `https://pt.forvo.com/word/${enc(w)}/#it`,
  gt: (w) => `https://translate.google.com/?sl=it&tl=pt&text=${enc(w)}&op=translate`,
  wr: (w) => `https://www.wordreference.com/iten/${enc(w)}`,
  rev: (w) => `https://context.reverso.net/traducao/italiano-portugues/${enc(w)}`,
  gpt: (prompt) => `https://chatgpt.com/?q=${enc(prompt)}`,
};
export const extLinks = (w, cls = '') => [['forvo', 'Forvo', 'Pronúncia no Forvo'], ['gt', 'Tradutor', 'Google Tradutor'], ['rev', 'Reverso', 'Exemplos no Reverso']]
  .map(([k, label, title]) => `<a class="${cls}" href="${links[k](w)}" target="_blank" rel="noopener" title="${title}">${label}</a>`).join('');

// ---------- modal ----------
export function openModal(html) { $('#modalBody').innerHTML = html; if (!$('#modal').open) $('#modal').showModal(); }
export function closeModal() { $('#modal').close(); }

export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
