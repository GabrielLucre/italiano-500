# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["piper-tts==1.9.2", "faster-whisper==1.2.1", "av>=12,<16"]
# ///
"""Voz local: fala italiano (Piper) e transcreve o microfone (Whisper). Nada sai do computador.

Conversa com src/voz.js por linhas JSON: entra {id, op, ...}, sai {id, ...} ou {id, erro}.
Termina sozinho quando a entrada fecha."""
import base64, io, json, os, sys, threading, wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

saida = os.fdopen(os.dup(1), "w", encoding="utf-8")
os.dup2(2, 1)  # as bibliotecas às vezes imprimem: isso não pode se misturar às respostas
DIR = Path(os.environ["VOZ_DIR"])
VOZ = os.environ.get("VOZ_PIPER", "it_IT-paola-medium")
MODELO = os.environ.get("VOZ_WHISPER", "small")
trava_saida = threading.Lock()
modelos, travas = {}, {"falar": threading.Lock(), "ouvir": threading.Lock()}


def piper():
    if "falar" not in modelos:
        from piper_tts import PiperVoice
        arquivo = DIR / f"{VOZ}.onnx"
        if not (arquivo.exists() and Path(f"{arquivo}.json").exists()):
            from piper_tts.download_voices import download_voice
            DIR.mkdir(parents=True, exist_ok=True)
            download_voice(VOZ, DIR)
        modelos["falar"] = PiperVoice.load(arquivo)
    return modelos["falar"]


def whisper():
    if "ouvir" not in modelos:
        from faster_whisper import WhisperModel
        opts = dict(device="cpu", compute_type="int8", cpu_threads=max(2, (os.cpu_count() or 4) // 2))
        try:
            modelos["ouvir"] = WhisperModel(MODELO, local_files_only=True, **opts)
        except Exception:  # ainda não foi baixado
            modelos["ouvir"] = WhisperModel(MODELO, **opts)
    return modelos["ouvir"]


def falar(p):
    from piper_tts import SynthesisConfig
    with travas["falar"]:
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            piper().synthesize_wav(p["texto"], w, syn_config=SynthesisConfig(length_scale=1 / p["velocidade"]))
    return {"audio": base64.b64encode(buf.getvalue()).decode()}


def amplificar(som):
    """Microfone baixo: sem isto, o detector de fala toma a voz por silêncio."""
    import numpy as np
    if not len(som):
        return som
    som = som - som.mean()
    pico = float(np.percentile(np.abs(som), 99.9))  # ignora estalos isolados
    return np.clip(som * min(0.7 / pico, 300), -1, 1) if pico > 1e-5 else som


def ouvir(p):
    from faster_whisper.audio import decode_audio
    with travas["ouvir"]:
        partes, _ = whisper().transcribe(amplificar(decode_audio(io.BytesIO(base64.b64decode(p["audio"])))), language="it", beam_size=5,
                                         vad_filter=True, condition_on_previous_text=False)
        return {"texto": " ".join(s.text.strip() for s in partes).strip()}


def preparar(p):
    for nome, carregar in (("falar", piper), ("ouvir", whisper)):
        if nome in p["o_que"]:
            with travas[nome]:
                carregar()
    return {"ok": True}


def atender(p):
    try:
        r = {"falar": falar, "ouvir": ouvir, "preparar": preparar}[p["op"]](p)
    except Exception as e:
        print(repr(e), file=sys.stderr)
        r = {"erro": f"{type(e).__name__}: {e}"}
    with trava_saida:
        saida.write(json.dumps({"id": p["id"], **r}) + "\n")
        saida.flush()


with ThreadPoolExecutor(4) as fila:
    for linha in sys.stdin:
        fila.submit(atender, json.loads(linha))
