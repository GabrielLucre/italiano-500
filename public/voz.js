// Ouvir, ditar e gravar. Usa a voz do computador onde o app roda (src/voz.js) e, sem ela, a do navegador.
import { api, apiBlob, links, OfflineError, toast } from './util.js';

const synth = window.speechSynthesis;
const offline = () => document.body.classList.contains('offline');

export const voice = {
  list: [],
  servidor: false,
  get rate() { return Number(localStorage.rate || 0.85); },
  set rate(v) { localStorage.rate = v; },
  get italian() { return this.list.filter((v) => v.lang?.toLowerCase().startsWith('it')); },
  pick() {
    const its = this.italian;
    return its.find((v) => v.voiceURI === localStorage.voice) || its.find((v) => /google|natural|neural/i.test(v.name)) || its[0];
  },
  /** A do computador é a padrão; a do navegador só se o usuário escolheu ou se não houver outra. */
  get usaServidor() { return this.servidor && !offline() && !this.italian.some((v) => v.voiceURI === localStorage.voice); },
  /** Dá para falar agora, sem abrir site externo? As vozes “Google” precisam de internet. */
  get pronta() { const v = this.pick(); return this.usaServidor || (!!v && (v.localService || navigator.onLine)); },
};
export function onVoices(fn) {
  const load = () => { voice.list = synth?.getVoices() ?? []; fn(); };
  load();
  synth?.addEventListener?.('voiceschanged', load);
  api('/api/voz').then((r) => { voice.servidor = r.disponivel; fn(); }, () => {});
}

export const speakable = (t) => t
  .replace(/```[\s\S]*?```/g, '')
  .replace(/\([^)]*\)/g, '')          // traduções entre parênteses
  .replace(/^✏️.*$/m, '')             // linha de correção
  .replace(/^💡.*$/m, '')             // dica de resposta, em português
  .replace(/[*_#`>]/g, '')
  .replace(/\p{Extended_Pictographic}/gu, '')
  .trim();

// ---------- falar ----------
const audio = new Audio();
const SILENCIO = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
let liberado = false;
/** Navegadores só deixam falar sozinho depois de um som iniciado por um toque ou clique. */
export function unlockVoice() {
  if (!liberado) { audio.src = SILENCIO; audio.play().then(() => { liberado = true; }, () => {}); }
  if (synth && !synth.speaking && voice.pick()) synth.speak(new SpeechSynthesisUtterance(''));
}

let vez = 0; // só a última fala pedida toca
export const shutUp = () => { vez++; audio.pause(); synth?.cancel(); };
export const falando = () => (!audio.paused && !audio.ended && audio.src !== SILENCIO) || !!synth?.speaking;

const prontos = new Map(); // falas recentes, para repetir na hora
async function somDoServidor(texto, velocidade) {
  const key = `${velocidade}|${texto}`;
  let url = prontos.get(key);
  if (!url) {
    const aviso = setTimeout(() => toast('Preparando a voz… (só demora na primeira vez)'), 1500);
    try { url = URL.createObjectURL(await apiBlob('/api/voz/falar', { texto, velocidade })); } finally { clearTimeout(aviso); }
    prontos.set(key, url);
    if (prontos.size > 40) { const [old, u] = prontos.entries().next().value; URL.revokeObjectURL(u); prontos.delete(old); }
  }
  return url;
}

function falarNoNavegador(text, slow) {
  const v = voice.pick();
  if (!v) return false;
  // uma fala por frase: o Chrome corta falas longas no meio
  for (const part of text.match(/[^.!?…\n]+[.!?…]*/g) ?? [text]) {
    if (!/\p{L}/u.test(part)) continue;
    const u = new SpeechSynthesisUtterance(part.trim());
    u.voice = v; u.lang = v.lang; u.rate = slow ? voice.rate * 0.65 : voice.rate;
    synth.speak(u);
  }
  return true;
}

export async function speak(text, slow = false) {
  shutUp();
  const minha = vez;
  if (!voice.usaServidor) {
    if (falarNoNavegador(text, slow)) return;
    if (offline()) return toast('Sem conexão e sem voz italiana neste aparelho');
    toast('Sem voz italiana: abrindo o Google Tradutor');
    return window.open(links.gt(text), '_blank');
  }
  if (!liberado) unlockVoice(); // ainda dentro do clique, antes de esperar o servidor
  try {
    const url = await somDoServidor(text, Number((voice.rate * (slow ? 0.65 : 1)).toFixed(2)));
    if (minha !== vez) return;
    audio.src = url;
    await audio.play();
    liberado = true;
  } catch (e) {
    if (minha !== vez || e.name === 'AbortError') return;
    if (e.name === 'NotAllowedError') return toast('O navegador bloqueou o som: clique em 🔊 para ouvir');
    if (!falarNoNavegador(text, slow)) toast(e.message);
  }
}

// ---------- ditar ----------
const MIC_ERRO = {
  NotAllowedError: 'Microfone bloqueado: libere no ícone à esquerda do endereço da página',
  NotFoundError: 'Nenhum microfone encontrado',
  NotReadableError: 'O microfone está em uso por outro programa',
};
const abrirMic = () => navigator.mediaDevices.getUserMedia({ audio: { autoGainControl: true, noiseSuppression: true, echoCancellation: true } });

/** Grava até a pessoa parar de falar (ou stop()) e transcreve no computador. Mesma forma de uso do SpeechRecognition. */
class Ditado extends EventTarget {
  #gravador = null; #cancelado = false; #parar = false; #btn;
  constructor(onText, btn) { super(); this.#btn = btn; this.#rodar(onText); }
  stop() { this.#parar = true; if (this.#gravador?.state === 'recording') this.#gravador.stop(); }
  abort() { this.#cancelado = true; this.stop(); }
  async #rodar(onText) {
    const btn = this.#btn;
    btn?.classList.add('rec');
    try {
      const { blob, fala, pico } = await this.#gravar();
      if (this.#cancelado) return;
      if (!blob) return;
      if (!fala && pico < 0.0003) return toast('O microfone está mudo: confira o volume de entrada do sistema');
      btn?.classList.replace('rec', 'pensando');
      this.dispatchEvent(new Event('transcrevendo'));
      const { texto } = await api('/api/voz/ouvir', { body: blob, timeout: 600_000 });
      if (this.#cancelado) return;
      if (texto) onText(texto, true);
      else toast(pico < 0.01 ? 'Não ouvi fala. O microfone está muito baixo: aumente o volume de entrada do sistema' : 'Não ouvi nenhuma fala');
    } catch (e) {
      if (!this.#cancelado) toast(MIC_ERRO[e.name] ?? (e instanceof OfflineError ? e.message : `Microfone: ${e.message}`));
    } finally {
      btn?.classList.remove('rec', 'pensando');
      this.dispatchEvent(new Event('end'));
    }
  }
  async #gravar() {
    const stream = await abrirMic();
    const ctx = new AudioContext();
    try {
      if (this.#parar) return { blob: null, fala: false, pico: 1 };
      api('/api/voz/preparar', { body: {}, timeout: 600_000 }).catch(() => {}); // carrega o modelo enquanto a pessoa fala
      const g = this.#gravador = new MediaRecorder(stream);
      const chunks = [];
      g.ondataavailable = (e) => chunks.push(e.data);
      const fim = new Promise((ok) => { g.onstop = ok; });
      const medidor = ctx.createAnalyser();
      medidor.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(medidor);
      const amostra = new Float32Array(medidor.fftSize);
      const inicio = performance.now();
      let ruido = Infinity, pico = 0, falou = 0, ultima = 0;
      const timer = setInterval(() => {
        medidor.getFloatTimeDomainData(amostra);
        const nivel = Math.sqrt(amostra.reduce((s, x) => s + x * x, 0) / amostra.length);
        const t = performance.now() - inicio;
        if (nivel > 0 && t > 200) ruido = Math.min(ruido * 1.005, nivel); // o microfone leva um instante para abrir
        pico = Math.max(pico, nivel);
        this.#btn?.style.setProperty('--nivel', Math.max(0, Math.min(1, (20 * Math.log10(nivel || 1e-6) + 65) / 45)).toFixed(2));
        if (nivel > Math.max(0.0008, ruido * 3)) { falou++; ultima = t; }
        const fala = falou >= 3; // 3 medidas: um estalo isolado não conta
        if ((fala && t - ultima > 1500) || (!fala && t > 8000) || t > 45_000) { if (g.state === 'recording') g.stop(); }
      }, 60);
      g.start();
      await fim;
      clearInterval(timer);
      return { blob: new Blob(chunks, { type: g.mimeType.split(';')[0].replace('video/', 'audio/') || 'audio/webm' }), fala: falou >= 3, pico };
    } finally {
      stream.getTracks().forEach((t) => t.stop());
      ctx.close();
    }
  }
}

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export function listen(onText, btn) {
  if (!window.isSecureContext) { toast('O microfone só funciona por HTTPS (veja “npm run celular”)'); return null; }
  shutUp();
  if (voice.servidor && !offline()) return new Ditado(onText, btn);
  if (!SR) { toast('Ditado indisponível: rode “npm run voz” no computador'); return null; }
  const r = new SR();
  r.lang = 'it-IT'; r.interimResults = true; r.continuous = false;
  btn?.classList.add('rec');
  r.onresult = (e) => onText([...e.results].map((x) => x[0].transcript).join(''), e.results[e.results.length - 1].isFinal);
  r.onerror = (e) => {
    if (e.error === 'network' || e.error === 'service-not-allowed') toast('Este navegador não tem ditado (o Chromium não traz). Rode “npm run voz” no computador ou use o Chrome');
    else if (e.error !== 'aborted') toast(e.error === 'no-speech' ? 'Não ouvi nenhuma fala' : `Microfone: ${e.error}`);
  };
  r.addEventListener('end', () => btn?.classList.remove('rec'));
  r.start();
  return r;
}

export async function recordAndPlay(btn) {
  if (btn.dataset.rec) return btn._rec.stop();
  shutUp();
  try {
    const stream = await abrirMic();
    const rec = new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      delete btn.dataset.rec; btn.textContent = '🎙 Gravar minha voz'; btn.classList.remove('bad');
      const url = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType }));
      const som = new Audio(url);
      som.onended = () => URL.revokeObjectURL(url);
      som.play();
    };
    rec.start();
    btn._rec = rec; btn.dataset.rec = 1; btn.textContent = '⏹ Parar e ouvir'; btn.classList.add('bad');
    setTimeout(() => rec.state === 'recording' && rec.stop(), 8000);
  } catch (e) { toast(MIC_ERRO[e.name] ?? 'Não consegui acessar o microfone'); }
}
