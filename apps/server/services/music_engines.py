"""Music generators the user can choose from, and how well each fits this computer.

Two are built in: ACE-Step (full songs with vocals) and Meta MusicGen (instrumental clips, small
and medium models also work on weak machines). The others are listed so people can see what
exists and what hardware they would need; they are marked as not yet built in.
"""
from __future__ import annotations

import os
import threading
from dataclasses import dataclass, asdict

from services.capabilities import Machine


@dataclass
class EngineInfo:
    id: str
    name: str
    kind: str                # "built-in" | "planned"
    description: str
    license: str
    vocals: bool
    max_seconds: int
    min_ram: float           # GB, below: unavailable
    vram: float              # GB, comfortable on a GPU
    cpu_speed: str           # what to expect without a fast GPU
    needs_cuda_for_comfort: bool = True
    hf_repo: str = ""
    note: str = ""


ENGINES: list[EngineInfo] = [
    EngineInfo("ace-step", "ACE-Step v1 (3.5B)", "built-in",
               "Full songs with vocals and lyrics, up to 10 minutes. LoRA styles supported.",
               "Apache-2.0", True, 600, 10, 8, "many hours per song on a CPU or AMD card (the 3.5B model is too big for a small PC)",
               note="Installed from Settings → AI Engines."),
    EngineInfo("musicgen-small", "MusicGen small (300M)", "built-in",
               "Instrumental tracks from a text description, light enough for old PCs. Up to 30 s in one go; longer tracks are built in 20 s steps and take proportionally longer.",
               "Weights CC-BY-NC 4.0 (non-commercial only)", False, 600, 6, 2,
               "measured on an i7-3930K: about 6 minutes for a 15 s clip, so around 12 minutes for 30 s", False, "facebook/musicgen-small"),
    EngineInfo("musicgen-medium", "MusicGen medium (1.5B)", "built-in",
               "Better quality instrumentals. Up to 30 s in one go, longer tracks in 20 s steps.",
               "Weights CC-BY-NC 4.0 (non-commercial only)", False, 600, 12, 8,
               "10 to 25 minutes for 30 s on a CPU", True, "facebook/musicgen-medium"),
    EngineInfo("musicgen-large", "MusicGen large (3.3B)", "built-in",
               "Best MusicGen quality. Needs a strong GPU.",
               "Weights CC-BY-NC 4.0 (non-commercial only)", False, 600, 16, 16,
               "not practical on a CPU", True, "facebook/musicgen-large"),
    EngineInfo("stable-audio-open", "Stable Audio Open (1.1B)", "planned",
               "Sound effects, loops and short music up to 47 s. Needs a free Hugging Face account to accept the licence.",
               "Stability AI Community licence", False, 47, 12, 8, "very slow on a CPU", True,
               "stabilityai/stable-audio-open-1.0", "Not built in yet."),
    EngineInfo("yue", "YuE (lyrics to full song)", "planned",
               "Full songs with vocals from lyrics, multi-minute. Very heavy.",
               "Apache-2.0", True, 300, 32, 24, "not practical on a CPU", True,
               "m-a-p/YuE-s1-7B-anneal-en-cot", "Not built in yet."),
    EngineInfo("diffrhythm", "DiffRhythm 1.2 (full songs, experimental)", "built-in",
               "Full songs with vocals from your lyrics: 95 s, or any length from 96 s up to 4 min 45 s in ONE go, "
               "style from a text description. Needs lyrics. Written from the project's code and not yet tested "
               "on real hardware by the developer: feedback welcome.",
               "Apache-2.0 (code and DiT weights)", True, 285, 16, 8, "not supported on a CPU by the authors", True,
               "ASLP-lab/DiffRhythm-1_2-full", "Needs an NVIDIA graphics card with 8 GB or more."),
    EngineInfo("minimax-music3", "MiniMax-Music3 (vocals, up to 5 min, NVIDIA, experimental)", "built-in",
               "Full songs with vocals from your lyrics and a style description, up to 5 minutes, 32 kHz stereo. "
               "Write the style as three lines: 'Genre: ... BPM: ... Key: ... mood', 'Vocals: ...', 'Arrangement: "
               "...'. Its licence allows commercial use with conditions: the product shows the name MiniMax-Music3, "
               "and music you publish must say clearly that it is machine-generated. Written from the model card "
               "and not yet tested on real hardware by the developer: feedback welcome.",
               "MiniMax-Music3 licence (commercial with conditions: show the model name, label published "
               "content as machine-generated; over 20 million US dollars revenue needs written permission)",
               True, 300, 16, 8, "not supported on a CPU by the authors", True,
               "MiniMaxAI/MiniMax-Music3", "Needs an NVIDIA graphics card with 8 GB or more."),
    EngineInfo("heartmula", "HeartMuLa 3B (vocals, up to 4 min, NVIDIA, experimental)", "built-in",
               "Full songs with vocals from your lyrics and style tags, up to 4 minutes, 48 kHz. Write the style as "
               "short comma-separated tags (genre, mood, instruments, voice). The authors list English, Chinese, "
               "Japanese, Korean and Spanish; other languages are not listed. Apache 2.0, commercial use allowed. "
               "Written from the project code and not yet tested on real hardware by the developer: feedback welcome.",
               "Apache-2.0 (code and weights)", True, 240, 16, 10, "not supported on a CPU by the authors", True,
               "HeartMuLa/HeartMuLa-oss-3B-happy-new-year", "Needs an NVIDIA graphics card with 10 GB or more."),
    EngineInfo("levo2", "LeVo 2 large (vocals, up to 4:30, NVIDIA, research use only)", "built-in",
               "Tencent's SongGeneration v2 through LeVo2.cpp (native, no Python): full songs with vocals from your "
               "lyrics and style tags, 48 kHz stereo. The authors list Chinese, English, Spanish, Japanese and more. "
               "LICENCE: the weights are for academic, research and education use only; commercial and production "
               "use are prohibited. Not yet tested on real hardware by the developer: feedback welcome.",
               "SongGeneration terms: academic, research and education use only (no commercial use)", True, 270, 16, 10,
               "not supported on a CPU here", True, "ckadirt/LeVo2-GGUF", "Needs an NVIDIA graphics card."),
    EngineInfo("audioldm2-music", "AudioLDM 2 (music)", "built-in",
               "Music clips of about 10 s from a text description (latent diffusion). Takes LoRA training well, "
               "see the AudioLDM LoRA paper in the manual.",
               "Research model, CC-BY-NC 4.0 (non-commercial only)", False, 10, 8, 4,
               "roughly 3 to 10 minutes for 10 s on a CPU", False, "cvssp/audioldm2-music"),
    EngineInfo("musicldm", "MusicLDM", "built-in",
               "Music clips of about 10 s, trained on music only (latent diffusion).",
               "Research model, check the model card (assume non-commercial)", False, 10, 8, 4,
               "roughly 3 to 10 minutes for 10 s on a CPU", False, "ucsd-reach/musicldm"),
    EngineInfo("ace-step-1.5", "ACE-Step 1.5 turbo (vocals, also on the CPU, experimental)", "built-in",
               "Songs with vocals from your lyrics, 10 s to 10 min. The 2B turbo model needs only 8 steps, so it is "
               "the singing model that also works on a PC without a suitable graphics card. Written from the project "
               "documentation and not yet tested on real hardware: feedback welcome.",
               "MIT (code); see the model card for the weights", True, 600, 12, 4,
               "slow on a CPU (minutes per song), but it works with 16 GB RAM", True, "ACE-Step/Ace-Step1.5",
               "Install it in Settings → AI Engines → ACE-Step 1.5."),
    EngineInfo("ace-step-1.5-xl", "ACE-Step 1.5 XL turbo (vocals, best sound, NVIDIA)", "built-in",
               "The XL series (April 2026) of ACE-Step 1.5: a 4B decoder for higher audio quality, same lyrics and "
               "style controls, 8 steps. 16 GB graphics memory works with CPU offload (used here), 20 GB without. "
               "Uses the ACE-Step 1.5 engine; the XL model (several GB) downloads on the first song.",
               "MIT (model card of ACE-Step/acestep-v15-xl-turbo)", True, 600, 16, 16,
               "very slow on a CPU; meant for an NVIDIA card", True, "ACE-Step/acestep-v15-xl-turbo",
               "Install ACE-Step 1.5 in Settings → AI Engines; choose the CUDA variant of PyTorch."),
    EngineInfo("ace-step-1.5-xl-sft", "ACE-Step 1.5 XL SFT (vocals, highest quality, slower, NVIDIA)", "built-in",
               "The XL model tuned for the highest audio quality (the authors rate it 'very high' quality, like XL "
               "turbo, with guidance that follows the style and lyrics more closely). 50 steps instead of 8, so about "
               "6 times slower than XL turbo: for final versions, XL turbo for drafts. 16 GB graphics memory works with "
               "CPU offload (used here), 20 GB without. The model (several GB) downloads on the first song.",
               "MIT (model card of ACE-Step/acestep-v15-xl-sft)", True, 600, 16, 16,
               "very slow on a CPU; meant for an NVIDIA card", True, "ACE-Step/acestep-v15-xl-sft",
               "Install ACE-Step 1.5 in Settings → AI Engines; choose the CUDA variant of PyTorch."),
]


def rate(e: EngineInfo, m: Machine) -> dict:
    v = m.vram_gb if m.cuda else 0.0
    r = m.ram_gb * 1.05
    if r < e.min_ram:
        status, why = "unavailable", f"Needs at least {e.min_ram:g} GB RAM; this PC has {m.ram_gb:g} GB."
    elif e.needs_cuda_for_comfort and not m.cuda:
        status, why = "slow", e.cpu_speed + "."
    elif e.needs_cuda_for_comfort and m.cuda and v < e.vram:
        status, why = "slow", f"{e.vram:g} GB GPU memory is comfortable; this GPU has {v:g} GB."
    elif not m.cuda:
        status, why = "slow", e.cpu_speed + "."
    else:
        status, why = "ready", ""
    if e.id == "diffrhythm":
        if not m.cuda:
            status = "unavailable"
            why = ("Needs an NVIDIA graphics card with CUDA (the authors name nothing for CPU or AMD). "
                   + (f"This PC has {m.best_gpu.name}." if m.best_gpu else "No dedicated graphics card found."))
        elif m.vram_gb < 8:
            status, why = "unavailable", f"Needs at least 8 GB graphics memory; this GPU has {m.vram_gb:g} GB."
        else:
            status = "ready" if m.vram_gb >= 12 else "slow"
            why = "" if m.vram_gb >= 12 else "8 GB is the stated minimum (with chunked decoding)."
            if dr_python() is None:
                why = (why + " Not installed yet: Settings → AI Engines → DiffRhythm.").strip()
    if e.id == "levo2":
        if not m.cuda:
            status, why = "unavailable", "Needs an NVIDIA graphics card with CUDA."
        else:
            status = "ready" if m.vram_gb >= 12 else "slow"
            why = "" if m.vram_gb >= 12 else "Less than 12 GB graphics memory: it may not fit."
        if levo_dir() is None:
            why = (why + " Not installed yet: Settings → AI Engines → LeVo 2.").strip()
    if e.id == "heartmula":
        if not m.cuda:
            status = "unavailable"
            why = "Needs an NVIDIA graphics card with CUDA (the authors name nothing for CPU or AMD)."
        elif m.vram_gb < 10:
            status, why = "unavailable", f"Needs about 10 GB graphics memory; this GPU has {m.vram_gb:g} GB."
        else:
            status = "ready" if m.vram_gb >= 16 else "slow"
            why = "" if m.vram_gb >= 16 else "Below 16 GB the parts load one at a time: it fits, but is slower."
        if heart_python() is None:
            why = (why + " Not installed yet: Settings → AI Engines → HeartMuLa.").strip()
    if e.id == "minimax-music3":
        if not m.cuda:
            status = "unavailable"
            why = "Needs an NVIDIA graphics card with CUDA (the authors name nothing for CPU or AMD)."
        elif m.vram_gb < 8:
            status, why = "unavailable", f"Needs at least 8 GB graphics memory; this GPU has {m.vram_gb:g} GB."
        else:
            status = "ready" if m.vram_gb >= 22 else "slow"
            why = "" if m.vram_gb >= 22 else "Below 22 GB the language model is streamed layer by layer: it fits, but is slower."
        if mm3_python() is None:
            why = (why + " Not installed yet: Settings → AI Engines → MiniMax-Music3.").strip()
    if e.id in ("ace-step-1.5", "ace-step-1.5-xl", "ace-step-1.5-xl-sft") and ace15_python() is None and status != "unavailable":
        why = (why + " Not installed yet: Settings → AI Engines → ACE-Step 1.5.").strip()
    gpu_note = ""
    if e.id == "musicgen-small" and dml_python() is not None and status != "unavailable":
        status, why = "ready", "Runs on your graphics card through DirectML: about 2.5 minutes per 15 s clip (measured on an AMD Radeon R9 290)."
        gpu_note = "gpu"
    elif e.id in ("musicgen-medium", "musicgen-large") and dml_python() is not None and status != "unavailable" \
            and e.id in dml_engines():
        status, why = "ready", "Runs on your AMD / Intel graphics card through DirectML (enough graphics memory)."
        gpu_note = "gpu"
    d = asdict(e)
    d.update(status=status, reason=why, usable=(e.kind == "built-in" and status != "unavailable"), accel=gpu_note)
    return d


def recommend(m: Machine) -> str:
    """The engine that gives a track in reasonable time on this computer."""
    if m.cuda and m.vram_gb >= 8 and m.ram_gb * 1.05 >= 16:
        return "ace-step"
    if m.cuda and m.vram_gb >= 8:
        return "musicgen-medium"
    return "musicgen-small"


def catalog(m: Machine, rec: str | None = None) -> list[dict]:
    rec = rec or recommend(m)
    out = []
    for e in ENGINES:
        d = rate(e, m)
        d["recommended"] = e.id == rec
        out.append(d)
    return out


LONG_MAX_SECONDS = 600      # tracks above 30 s are built in steps (services/musicgen_long.py)


# ── MusicGen ──────────────────────────────────────────────────────────────────

_mg: dict = {"id": None, "model": None, "processor": None, "device": "cpu"}
_mg_lock = threading.Lock()


def musicgen_ready() -> tuple[bool, str]:
    try:
        import transformers  # noqa: F401
        import torch  # noqa: F401
        import scipy  # noqa: F401
        return True, ""
    except Exception as e:  # pragma: no cover - depends on the install
        return False, f"{type(e).__name__}: {e}"


# memory one batch row needs while generating (key/value cache of a 30 s step, with guidance), in GB
_MG_ROW_GB = {"musicgen-small": 0.7, "musicgen-medium": 2.0, "musicgen-large": 2.8}
MG_MAX_BATCH = 4


def musicgen_batch_size(engine_id: str, wanted: int, available_gb: float | None = None) -> int:
    """How many clips to make side by side on the CPU: up to 4, as many as 70 % of the free RAM allows."""
    if wanted <= 1:
        return 1
    if available_gb is None:
        try:
            import psutil
            available_gb = psutil.virtual_memory().available / 1024**3
        except Exception:
            available_gb = 4.0
    row = _MG_ROW_GB.get(engine_id, 2.0)
    fit = int((available_gb * 0.7) // row)
    return max(1, min(wanted, MG_MAX_BATCH, fit))


def generate_musicgen(engine_id: str, prompt: str, seconds: int, seed: int, wav_path: str,
                      guidance: float = 3.0, on_step=None) -> float:
    """Render one clip to a WAV file; returns its length in seconds."""
    return generate_musicgen_batch(engine_id, prompt, seconds, seed, [wav_path], guidance, on_step)[0]


def generate_musicgen_batch(engine_id: str, prompt: str, seconds: int, seed: int, wav_paths: list[str],
                            guidance: float = 3.0, on_step=None) -> list[float]:
    """Render len(wav_paths) different clips in one pass (see musicgen_long.generate_long_batch)."""
    import numpy as np
    import torch
    from scipy.io import wavfile
    from transformers import AutoProcessor, MusicgenForConditionalGeneration

    info = next((e for e in ENGINES if e.id == engine_id), None)
    if info is None or not info.hf_repo or info.kind != "built-in":
        raise ValueError(f"Unknown music engine: {engine_id}")

    with _mg_lock:
        if _mg["id"] != engine_id:
            _mg.update(id=None, model=None, processor=None)
            device = "cuda" if torch.cuda.is_available() else "cpu"
            dtype = torch.float16 if device == "cuda" else torch.float32
            _mg["processor"] = AutoProcessor.from_pretrained(info.hf_repo)
            _mg["model"] = MusicgenForConditionalGeneration.from_pretrained(info.hf_repo, torch_dtype=dtype).to(device)
            _mg["device"] = device
            _mg["id"] = engine_id
        model, processor, device = _mg["model"], _mg["processor"], _mg["device"]

    from services.musicgen_long import generate_long_batch
    from transformers import StoppingCriteria, StoppingCriteriaList

    seconds = max(1, min(seconds, LONG_MAX_SECONDS))
    rate = model.config.audio_encoder.sampling_rate

    def make_stop(tick):
        class _Tick(StoppingCriteria):          # called once per generated token: gives a real progress bar
            def __call__(self, input_ids, scores, **kw):
                tick(int(input_ids.shape[-1]))
                return False
        return StoppingCriteriaList([_Tick()])

    clips = generate_long_batch(model, processor, device, prompt, seconds, seed, guidance, rate, len(wav_paths),
                                on_step=on_step, to_device=lambda v: v.to(device), make_stop=make_stop)
    out = []
    for data, wav_path in zip(clips, wav_paths):
        wavfile.write(wav_path, rate, (np.clip(data, -1.0, 1.0) * 32767).astype(np.int16))
        out.append(len(data) / float(rate))
    return out


# ── AudioLDM 2 / MusicLDM (diffusers) ─────────────────────────────────────────

_df: dict = {"id": None, "pipe": None, "device": "cpu"}
_df_lock = threading.Lock()


def generate_diffusers(engine_id: str, prompt: str, seconds: int, seed: int, wav_path: str,
                       guidance: float = 3.5, on_step=None, steps: int = 40) -> float:
    import numpy as np
    import torch
    from scipy.io import wavfile

    info = next((e for e in ENGINES if e.id == engine_id), None)
    if info is None or not info.hf_repo or info.kind != "built-in":
        raise ValueError(f"Unknown music engine: {engine_id}")
    with _df_lock:
        if _df["id"] != engine_id:
            _df.update(id=None, pipe=None)
            if engine_id == "musicldm":
                from diffusers import MusicLDMPipeline as Pipe
            else:
                from diffusers import AudioLDM2Pipeline as Pipe
            device = "cuda" if torch.cuda.is_available() else "cpu"
            dtype = torch.float16 if device == "cuda" else torch.float32
            _df["pipe"] = Pipe.from_pretrained(info.hf_repo, torch_dtype=dtype).to(device)
            _df["device"] = device
            _df["id"] = engine_id
        pipe, device = _df["pipe"], _df["device"]
    seconds = max(2, min(seconds, info.max_seconds))
    gen = torch.Generator(device=device).manual_seed(seed % (2**31))
    if on_step:
        on_step(0, steps)
    out = pipe(prompt, negative_prompt="low quality, average quality", num_inference_steps=steps,
               audio_length_in_s=float(seconds), guidance_scale=guidance, generator=gen,
               callback=(lambda i, t, latents: on_step(i + 1, steps)) if on_step else None, callback_steps=1)
    audio = np.asarray(out.audios[0], dtype=np.float32).reshape(-1)
    audio = np.clip(audio, -1.0, 1.0)
    rate = 16000                                    # both pipelines output 16 kHz mono
    wavfile.write(wav_path, rate, (audio * 32767).astype(np.int16))
    return len(audio) / float(rate)


# ── graphics card path (AMD / Intel through DirectML) ────────────────────────

def dml_python() -> str | None:
    """Python of the separate DirectML environment, if the user installed it."""
    p = os.environ.get("AMS_DML_PYTHON")
    return p if p and os.path.exists(p) else None


DML_ENGINES = {"musicgen-small"}      # measured to work on a 4 GB card (Radeon R9 290)
# Bigger MusicGen models on the graphics card (fp32: the weights alone need about 6 GB and 13 GB):
DML_BY_VRAM = (("musicgen-medium", 8.0), ("musicgen-large", 16.0))


def dml_gpu_vram() -> float:
    """GPU memory of the best AMD / Intel card (DirectML); 0 when unknown or none."""
    try:
        from services.capabilities import get_report
        gpus = get_report()["machine"].get("gpus", [])
        return max((float(g.get("vram_gb") or 0) for g in gpus if g.get("vendor") in ("amd", "intel")), default=0.0)
    except Exception:  # noqa: BLE001
        return 0.0


def dml_engines(vram_gb: float | None = None) -> set[str]:
    """Models that run on an AMD / Intel card through DirectML: MusicGen small on any DirectX 12 card,
    medium and large when the card has the memory for them."""
    v = dml_gpu_vram() if vram_gb is None else vram_gb
    return set(DML_ENGINES) | {e for e, need in DML_BY_VRAM if v >= need}


def can_use_dml(engine_id: str) -> bool:
    return dml_python() is not None and engine_id in dml_engines()


def generate_dml(engine_id: str, prompt: str, seconds: int, seed: int, wav_path: str,
                 guidance: float = 3.0, on_step=None, on_stage=None, on_proc=None) -> float:
    """Run MusicGen in the DirectML environment (a separate process) and stream its progress."""
    import json
    import subprocess
    import tempfile

    info = next(e for e in ENGINES if e.id == engine_id)
    req = {"repo": info.hf_repo, "prompt": prompt, "seconds": max(1, min(seconds, LONG_MAX_SECONDS)),
           "seed": seed, "guidance": guidance, "out": wav_path}
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
        json.dump(req, f)
        req_path = f.name
    worker = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dml_worker.py")
    proc = subprocess.Popen([dml_python(), worker, req_path], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding="utf-8", errors="replace",
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if on_proc:
        on_proc(proc)                             # lets the caller stop it (Cancel button)
    seconds_out, error = None, None
    assert proc.stdout is not None
    try:
        for line in proc.stdout:
            line = line.strip()
            if not line.startswith("{"):
                continue                              # library warnings
            try:
                m = json.loads(line)
            except ValueError:
                continue
            if "error" in m:
                error = m["error"]
            elif m.get("done"):
                seconds_out = float(m["seconds"])
            elif m.get("stage") == "load" and on_stage:
                on_stage("load", m.get("text", "Loading the model onto the graphics card"))
            elif m.get("step") is not None and on_step:
                if m.get("text") and on_stage:
                    on_stage("render", m["text"])
                on_step(m["step"], m["total"])
    except BaseException:
        proc.kill()          # Cancel button or an error: never leave the worker running
        raise
    code = proc.wait()
    try:
        os.unlink(req_path)
    except OSError:
        pass
    if seconds_out is None:
        raise RuntimeError(error or f"The graphics card worker stopped (exit code {code}).")
    return seconds_out


# ── DiffRhythm (own environment, cloned repository, subprocess) ──────────────

# ── ACE-Step 1.5 (own environment, cloned repository, subprocess) ──────────────

LANG_CODES = {"english": "en", "german": "de", "deutsch": "de", "french": "fr", "spanish": "es", "italian": "it",
              "portuguese": "pt", "chinese": "zh", "japanese": "ja", "korean": "ko", "russian": "ru", "dutch": "nl"}


def ace15_python() -> str | None:
    p = os.environ.get("AMS_ACE15_PYTHON")
    return p if p and os.path.exists(p) else None


def ace15_repo() -> str | None:
    p = os.environ.get("AMS_ACE15_REPO")
    return p if p and os.path.exists(os.path.join(p, "acestep", "inference.py")) else None


MEMORY_WORDS = ("not enough memory", "defaultcpuallocator", "out of memory", "1455", "paging file", "memoryerror")


def generate_ace15(song: dict, wav_path: str, on_stage=None, on_step=None, on_proc=None, log=print, on_warning=None,
                   more: list[dict] | None = None, on_done=None) -> float:
    """ACE-Step 1.5 with several takes. If memory runs out part way (a PC with 12 GB RAM made 3 of 4 takes), the
    finished takes are kept and the rest is made by a fresh worker process, which starts with all memory free."""
    takes = [{"seed": song.get("seed"), "out": wav_path}] + list(more or [])
    done: set[int] = set()
    first: float | None = None
    for attempt in range(3):
        todo = [i for i in range(len(takes)) if i not in done]
        if not todo:
            break

        def mark(k: int, secs: float, todo=todo) -> None:
            nonlocal first
            index = todo[k]
            done.add(index)
            if index == 0:
                first = secs
            if on_done:
                on_done(index, secs)
        try:
            _run_ace15(dict(song, seed=takes[todo[0]]["seed"]), takes[todo[0]]["out"], on_stage, on_step, on_proc, log,
                       on_warning, [takes[i] for i in todo[1:]], mark)
        except RuntimeError as e:
            left = [i for i in range(len(takes)) if i not in done]
            if attempt < 2 and done and left and any(w in str(e).lower() for w in MEMORY_WORDS):
                log(f"[ACE-Step 1.5] memory ran out after {len(done)} of {len(takes)} takes: starting again for the other {len(left)}")
                if on_warning:
                    on_warning(f"The memory ran out after {len(done)} of {len(takes)} takes; ACE-Step was started again for the rest.")
                continue
            raise
    if first is None:
        raise RuntimeError("ACE-Step 1.5 made no song.")
    return first


def _run_ace15(song: dict, wav_path: str, on_stage=None, on_step=None, on_proc=None, log=print, on_warning=None,
               more: list[dict] | None = None, on_done=None) -> float:
    """Run ACE-Step 1.5 (services/ace15_worker.py) in its own environment. Returns the song length in seconds.

    `song`: caption, lyrics, instrumental, seconds, bpm, key, time_signature, language, seed.
    `more`: further takes [{"seed", "out"}] made in the same run (the model is loaded once); `on_done(index, seconds)`
    is called as each take is ready (index 0 = `wav_path`)."""
    import json
    import subprocess
    import tempfile

    py, repo = ace15_python(), ace15_repo()
    if not py or not repo:
        raise RuntimeError("ACE-Step 1.5 is not installed. Open Settings → AI Engines, tick ACE-Step 1.5 and press Install selected.")
    lang = (song.get("language") or "").strip().lower()
    req = dict(song, out=wav_path, more=more or [], repo=repo, checkpoints=os.environ.get("AMS_ACE15_CKPT", ""),
               language=LANG_CODES.get(lang, lang[:2] if len(lang) == 2 else "unknown"))
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
        json.dump(req, f)
        req_path = f.name
    # what the model gets, in the log: to tell "the lyrics did not arrive" from "the model did not sing them"
    log("[ACE-Step 1.5] style: %s | lyrics: %d lines, %d characters%s | language: %s | %s s" % (
        (req.get("caption") or "")[:200], len([l for l in (req.get("lyrics") or "").splitlines() if l.strip()]),
        len(req.get("lyrics") or ""), " (instrumental)" if req.get("instrumental") else "", req["language"], req.get("seconds")))
    worker = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ace15_worker.py")
    env = dict(os.environ, PYTHONPATH=repo, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1", ACESTEP_INIT_LLM="false")
    # ACE-Step stops a song after 600 s ("timed out ... GPU ran out of VRAM"); on a processor a 4-minute song takes
    # far longer. Allow 6 hours: the Cancel button still stops it at any time.
    env.setdefault("ACESTEP_GENERATION_TIMEOUT", "21600")
    if req["checkpoints"]:
        env["ACESTEP_CHECKPOINTS_DIR"] = req["checkpoints"]
    proc = subprocess.Popen([py, worker, req_path], cwd=repo, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding="utf-8", errors="replace",
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if on_proc:
        on_proc(proc)                               # lets the caller stop it (Cancel button)
    seconds_out, error, tail, last_text = None, None, [], ""
    assert proc.stdout is not None
    try:
        for line in proc.stdout:
            line = line.strip()
            if not line.startswith("{"):
                if line:
                    tail.append(line[-300:])
                    del tail[:-20]
                    log("[ACE-Step 1.5] " + line[:300])
                continue
            try:
                m = json.loads(line)
            except ValueError:
                continue
            if "error" in m:
                error = m["error"]
            elif m.get("warning"):
                if on_warning:
                    on_warning(str(m["warning"]))
                log("[ACE-Step 1.5] " + str(m["warning"]))
            elif m.get("done"):
                secs = float(m["seconds"])
                if int(m.get("index", 0)) == 0:
                    seconds_out = secs
                if on_done:
                    on_done(int(m.get("index", 0)), secs)
            elif m.get("stage") and on_stage:
                on_stage(m["stage"], m.get("text", ""))
            elif m.get("step") is not None:
                # ACE-Step names its phases ("Decoding audio..." at 80 %, which takes minutes on the processor with
                # no further progress): show the name, so a bar standing still is not taken for a hang
                text = str(m.get("text") or "")
                if text and text != last_text and on_stage:
                    last_text = text
                    on_stage("render", text + (" (this part takes a few minutes on the processor; the bar stands still)" if "decod" in text.lower() else ""))
                if on_step:
                    on_step(int(m["step"]), int(m.get("total", 100)))
    except BaseException:
        proc.kill()          # Cancel button or an error: never leave the worker running
        raise
    code = proc.wait()
    try:
        os.unlink(req_path)
    except OSError:
        pass
    if seconds_out is None or error:
        text = error or ("ACE-Step 1.5 stopped (exit code %s): %s" % (code, " | ".join(tail[-3:])))
        raise RuntimeError(explain_memory_error(text))
    return seconds_out


def explain_memory_error(text: str) -> str:
    """Windows error 1455 ("the paging file is too small"): on the processor the model is loaded in full precision
    (about 12 to 14 GB); with 16 GB RAM Windows covers the rest with its paging file, which is often set too small.
    Say what to do instead of only the Windows message."""
    low = text.lower()
    if "1455" in low or "auslagerungsdatei" in low or "paging file" in low or "pagefile" in low:
        return ("Windows ran out of virtual memory while loading the model (the paging file is too small; the model "
                "needs about 12 to 14 GB on the processor). Fix it once: Windows search 'Advanced system settings' -> "
                "Performance 'Settings…' -> 'Advanced' -> Virtual memory 'Change…' -> tick 'Automatically manage paging "
                "file size for all drives' (or set a custom size of 16384 to 32768 MB on a drive with that much free "
                "space) -> Set -> OK, then restart Windows. Close other programs while the song is made. "
                "(Windows: " + text[-160:] + ")")
    return text


def mm3_python() -> str | None:
    p = os.environ.get("AMS_MM3_PYTHON")
    return p if p and os.path.exists(p) else None


def mm3_lyrics(lyrics: str) -> str:
    """MiniMax-Music3 reads section tags such as [verse] and [chorus], each on its own line. Notes inside a tag
    ("[Verse - Ela, suave]") are dropped: performance notes belong in the style description."""
    import re
    out = []
    for line in (lyrics or "").splitlines():
        s = line.strip()
        m = re.fullmatch(r"\[([^\]]+)\]", s)
        if m:
            name = re.split(r"\s+[-–:(]\s*|\s*[-–:(]\s+", m.group(1).strip())[0].strip().lower()
            out.append(f"[{name}]")
        else:
            out.append(s)
    return "\n".join(out).strip()


def generate_minimax3(prompt: str, lyrics: str, seconds: float, seed: int, wav_path: str, on_stage=None,
                      on_step=None, log=print, on_proc=None, low_vram: bool = True) -> float:
    """Run MiniMax-Music3 in its own environment. Returns the length of the written song in seconds."""
    import json
    import re
    import subprocess
    import tempfile
    import wave

    py = mm3_python()
    if not py:
        raise RuntimeError("MiniMax-Music3 is not installed. Open Settings → AI Engines, tick MiniMax-Music3 and "
                           "press Install selected.")
    text = mm3_lyrics(lyrics)
    if not text:
        raise RuntimeError("MiniMax-Music3 sings your lyrics: please enter lyrics with section tags like [verse].")
    work = tempfile.mkdtemp(prefix="ams_mm3_")
    req_path = os.path.join(work, "request.json")
    with open(req_path, "w", encoding="utf-8") as f:
        json.dump({"prompt": prompt or "Genre: pop.", "lyrics": text, "seconds": max(10.0, min(float(seconds), 300.0)),
                   "seed": int(seed), "out": wav_path, "low_vram": low_vram}, f)
    worker = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mm3_worker.py")
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
    proc = subprocess.Popen([py, worker, req_path], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding="utf-8", errors="replace",
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if on_proc:
        on_proc(proc)
    tail: list[str] = []
    bar = re.compile(r"(\d+)/(\d+)\s*\[")
    rendering = False
    buf = ""
    assert proc.stdout is not None
    try:
        while True:                                     # tqdm redraws its line with \r
            ch = proc.stdout.read(1)
            if ch == "":
                break
            if ch not in ("\r", "\n"):
                buf += ch
                continue
            line, buf = buf.strip(), ""
            if not line:
                continue
            tail.append(line[-300:])
            del tail[:-30]
            log("[MiniMax-Music3] " + line[:300])
            if line.startswith("STAGE ") and on_stage:
                _, st, tx = line.split(" ", 2)
                rendering = st == "render"
                on_stage(st, tx)
            m = bar.search(line)
            if m and on_step and rendering:
                on_step(int(m.group(1)), int(m.group(2)))
    except BaseException:
        proc.kill()
        raise
    code = proc.wait()
    if code != 0 or not os.path.exists(wav_path):
        err = next((l for l in reversed(tail) if l.startswith("ERROR:")), None)
        raise RuntimeError("MiniMax-Music3 failed: " + (err[6:].strip() if err else _dr_error(tail).replace("DiffRhythm", "MiniMax-Music3")))
    with wave.open(wav_path, "rb") as w:
        return w.getnframes() / float(w.getframerate())


def levo_dir() -> str | None:
    d = os.environ.get("AMS_LEVO_DIR")
    return d if d and os.path.exists(os.path.join(d, "bin", "levo-cli.exe")) else None


LEVO_INSTRUMENTAL = ("intro", "outro", "inst")


def levo_lyrics(lyrics: str) -> str:
    """LeVo 2 reads '[structure] line. line. ; [structure] ...': sections separated by ';', sentences by '.', only
    [verse], [chorus] and [bridge] carry words; [intro|inst|outro-short|medium|long] are instrumental."""
    import re
    sections: list[tuple[str, list[str]]] = []
    for line in (lyrics or "").splitlines():
        s = line.strip()
        m = re.fullmatch(r"\[([^\]]+)\]", s)
        if m:
            name = re.split(r"\s+[-–:(]\s*|\s*[-–:(]\s+", m.group(1).strip())[0].strip().lower()
            sections.append((name, []))
        elif s:
            if not sections:
                sections.append(("verse", []))
            sections[-1][1].append(s.rstrip(".,;:!?…").replace(";", ",").replace(".", ","))
    out = []
    for name, lines in sections:
        if name in ("end",):
            continue
        if lines:
            tag = "chorus" if "chorus" in name else "bridge" if "bridge" in name else "verse"
            out.append(f"[{tag}] " + ". ".join(lines) + ".")
        else:
            kind = next((k for k in LEVO_INSTRUMENTAL if name.startswith(k)), "inst")
            out.append(f"[{kind}-short]" if kind != "inst" else "[inst-medium]")
    return " ; ".join(out)


def generate_levo2(prompt: str, lyrics: str, seconds: float, seed: int, wav_path: str, on_stage=None, on_step=None,
                   log=print, on_proc=None) -> float:
    """LeVo 2 through LeVo2.cpp: levo-cli makes the audio tokens, levo-render turns them into a 48 kHz WAV."""
    import re
    import subprocess
    import tempfile
    import wave

    d = levo_dir()
    if not d:
        raise RuntimeError("LeVo 2 is not installed. Open Settings → AI Engines, tick LeVo 2 and press Install selected.")
    text = levo_lyrics(lyrics)
    if "[verse]" not in text and "[chorus]" not in text and "[bridge]" not in text:
        raise RuntimeError("LeVo 2 sings your lyrics: please enter lyrics with section tags like [Verse] and [Chorus].")
    work = tempfile.mkdtemp(prefix="ams_levo_")
    lyr = os.path.join(work, "lyrics.txt")
    with open(lyr, "w", encoding="utf-8") as f:
        f.write(text)
    tokens = os.path.join(work, "tokens.npy")
    exe = lambda n: os.path.join(d, "bin", n)
    model = lambda k, dflt: os.path.join(d, os.environ.get(k, dflt))
    steps = [
        ("Composing the song", [exe("levo-cli.exe"), "--model", model("AMS_LEVO_LM", "LeVo2-v2-large-Q6_K.gguf"),
                                "--lyrics", lyr, "--prompt", heart_tags(prompt).replace(",", ", "),
                                "--duration", str(int(max(10, min(seconds, 270)))), "--output", tokens,
                                "--backend", "cuda", "--seed", str(int(seed) % (2**31)), "--progress-interval", "1"]),
        ("Rendering the audio", [exe("levo-render.exe"), tokens, "--flow-model", model("AMS_LEVO_FLOW", "LeVo2-v2-flow-Q6_K.gguf"),
                                 "--vae-model", model("AMS_LEVO_VAE", "LeVo2-v2-vae-F16.gguf"), "--output", wav_path,
                                 "--backend", "cuda", "--steps", "50", "--cfg", "1.5", "--seed", str(int(seed) % (2**31)),
                                 "--progress-interval", "1"]),
    ]
    bar = re.compile(r"(\d+)\s*/\s*(\d+)")
    for text_stage, cmd in steps:
        if on_stage:
            on_stage("render", text_stage)
        proc = subprocess.Popen(cmd, cwd=os.path.join(d, "bin"), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                text=True, encoding="utf-8", errors="replace",
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if on_proc:
            on_proc(proc)
        tail: list[str] = []
        assert proc.stdout is not None
        try:
            for line in proc.stdout:
                line = line.strip()
                if not line:
                    continue
                tail.append(line[-300:])
                del tail[:-30]
                log("[LeVo 2] " + line[:300])
                m = bar.findall(line)
                if m and on_step:
                    done, total = m[-1]
                    if int(total) > 0:
                        on_step(int(done), int(total))
        except BaseException:
            proc.kill()
            raise
        if proc.wait() != 0:
            raise RuntimeError("LeVo 2 failed: " + " | ".join(tail[-3:]))
    if not os.path.exists(wav_path):
        raise RuntimeError("LeVo 2 finished without writing the song.")
    with wave.open(wav_path, "rb") as w:
        return w.getnframes() / float(w.getframerate())


def heart_python() -> str | None:
    p = os.environ.get("AMS_HEART_PYTHON")
    return p if p and os.path.exists(p) else None


def heart_tags(prompt: str) -> str:
    """HeartMuLa reads style tags separated by commas without spaces ("piano,happy,wedding")."""
    import re
    parts = [p.strip() for p in re.split(r"[,;\n]+", prompt or "") if p.strip()]
    return ",".join(parts) or "pop"


def _run_worker(name: str, py: str, worker: str, request: dict, wav_path: str, on_stage=None, on_step=None,
                log=print, on_proc=None) -> float:
    """Run a model worker (services/*_worker.py) in its own environment: it reads a JSON request, prints
    "STAGE <stage> <text>" lines and tqdm bars, and writes wav_path. Returns the song length in seconds."""
    import json
    import re
    import subprocess
    import tempfile
    import wave

    work = tempfile.mkdtemp(prefix="ams_worker_")
    req_path = os.path.join(work, "request.json")
    with open(req_path, "w", encoding="utf-8") as f:
        json.dump(request, f)
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
    proc = subprocess.Popen([py, os.path.join(os.path.dirname(os.path.abspath(__file__)), worker), req_path], env=env,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                            errors="replace", creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if on_proc:
        on_proc(proc)
    tail: list[str] = []
    bar = re.compile(r"(\d+)/(\d+)\s*\[")
    rendering = False
    buf = ""
    assert proc.stdout is not None
    try:
        while True:                                     # tqdm redraws its line with \r
            ch = proc.stdout.read(1)
            if ch == "":
                break
            if ch not in ("\r", "\n"):
                buf += ch
                continue
            line, buf = buf.strip(), ""
            if not line:
                continue
            tail.append(line[-300:])
            del tail[:-30]
            log(f"[{name}] " + line[:300])
            if line.startswith("STAGE ") and on_stage:
                _, st, tx = line.split(" ", 2)
                rendering = st == "render"
                on_stage(st, tx)
            m = bar.search(line)
            if m and on_step and rendering:
                on_step(int(m.group(1)), int(m.group(2)))
    except BaseException:
        proc.kill()
        raise
    code = proc.wait()
    if code != 0 or not os.path.exists(wav_path):
        err = next((l for l in reversed(tail) if l.startswith("ERROR:")), None)
        raise RuntimeError(f"{name} failed: " + (err[6:].strip() if err else _dr_error(tail).replace("DiffRhythm", name)))
    with wave.open(wav_path, "rb") as w:
        return w.getnframes() / float(w.getframerate())


def generate_heartmula(prompt: str, lyrics: str, seconds: float, seed: int, wav_path: str, on_stage=None, on_step=None,
                       log=print, on_proc=None, low_vram: bool = True) -> float:
    """Run HeartMuLa 3B in its own environment. Returns the length of the written song in seconds."""
    py = heart_python()
    if not py:
        raise RuntimeError("HeartMuLa is not installed. Open Settings → AI Engines, tick HeartMuLa and press Install selected.")
    text = mm3_lyrics(lyrics)                 # plain section tags; HeartMuLa uses [Verse], [Chorus] ...
    text = "\n".join(l[:1] + l[1:2].upper() + l[2:] if l.startswith("[") else l for l in text.splitlines())
    if not text.strip():
        raise RuntimeError("HeartMuLa sings your lyrics: please enter lyrics with section tags like [Verse].")
    ckpt = os.environ.get("AMS_HEART_CKPT") or os.path.join(os.path.dirname(py), "..", "ckpt")
    return _run_worker("HeartMuLa", py, "heart_worker.py",
                       {"tags": heart_tags(prompt), "lyrics": text, "seconds": max(10.0, min(float(seconds), 240.0)),
                        "out": wav_path, "ckpt": ckpt, "low_vram": low_vram, "seed": int(seed)}, wav_path,
                       on_stage=on_stage, on_step=on_step, log=log, on_proc=on_proc)


def dr_python() -> str | None:
    p = os.environ.get("AMS_DR_PYTHON")
    return p if p and os.path.exists(p) else None


def dr_repo() -> str | None:
    p = os.environ.get("AMS_DR_REPO")
    return p if p and os.path.exists(os.path.join(p, "infer", "infer.py")) else None


def lyrics_to_lrc(lyrics: str, seconds: int) -> str:
    """DiffRhythm reads lyrics as '[mm:ss.xx]text' lines (fixed column slices). Spread plain lines over the song."""
    import re
    lines = [l.strip() for l in lyrics.splitlines()]
    lines = [l for l in lines if l and not re.fullmatch(r"\[[^\]]*\]", l)]     # drop [Verse] / [Chorus] tags
    if not lines:
        return ""
    start, end = 4.0, max(8.0, seconds - 14.0)          # leave room for an intro and an outro
    out = []
    for i, text in enumerate(lines):
        t = start if len(lines) == 1 else start + i * (end - start) / (len(lines) - 1)
        out.append(f"[{int(t // 60):02d}:{t % 60:05.2f}]{text}")
    return "\n".join(out) + "\n"


def _dr_error(tail: list[str]) -> str:
    """The message for a failed DiffRhythm run. A CUDA error ends with three general lines ("CUDA kernel errors might
    be asynchronously reported...", "For debugging consider...", "Compile with TORCH_USE_CUDA_DSA..."): the line that
    says what went wrong comes before them, so it is looked for instead of showing only the last three lines."""
    cuda = next((l for l in tail if "CUDA error" in l or "no kernel image" in l), None)
    if cuda and "no kernel image" in cuda:
        return (cuda + " | The PyTorch in the DiffRhythm environment does not support this graphics card (RTX 50 cards "
                "need a CUDA 12.8 build). Install DiffRhythm again in Settings > AI Engines: it then gets a PyTorch "
                "that fits the card.")
    if cuda:
        return cuda
    return " | ".join(tail[-3:])


def generate_diffrhythm(prompt: str, lyrics: str, seconds: int, wav_path: str, on_stage=None, on_step=None,
                        log=print, on_proc=None) -> float:
    """Run DiffRhythm's infer.py. Returns the length of the written song in seconds."""
    import re
    import shutil
    import subprocess
    import tempfile
    import wave

    py, repo = dr_python(), dr_repo()
    if not py or not repo:
        raise RuntimeError("DiffRhythm is not installed. Open Settings → AI Engines, tick DiffRhythm and press Install selected.")
    lrc = lyrics_to_lrc(lyrics, seconds)
    if not lrc:
        raise RuntimeError("DiffRhythm sings your lyrics: please enter lyrics (one line per sung line).")
    seconds = 95 if seconds <= 95 else min(seconds, 285)          # the model takes exactly 95 or 96 to 285 s
    work = tempfile.mkdtemp(prefix="ams_dr_")
    lrc_path = os.path.join(work, "lyrics.lrc")
    with open(lrc_path, "w", encoding="utf-8") as f:
        f.write(lrc)
    out_dir = os.path.join(work, "out")
    env = dict(os.environ, PYTHONPATH=repo, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
    # on Windows the phonemizer needs the eSpeak NG library; its installer puts it here
    esp = r"C:\Program Files\eSpeak NG"
    if os.path.isdir(esp):
        env.setdefault("PHONEMIZER_ESPEAK_LIBRARY", os.path.join(esp, "libespeak-ng.dll"))
        env.setdefault("PHONEMIZER_ESPEAK_PATH", esp)
    elif os.name == "nt" and not env.get("PHONEMIZER_ESPEAK_LIBRARY"):
        raise RuntimeError("DiffRhythm needs eSpeak NG. Install it from https://github.com/espeak-ng/espeak-ng/releases "
                           "(the .msi), then try again.")
    cmd = [py, os.path.join("infer", "infer.py"), "--lrc-path", lrc_path, "--ref-prompt", prompt or "pop",
           "--audio-length", str(seconds), "--output-dir", out_dir, "--chunked"]
    if on_stage:
        on_stage("load", "Loading DiffRhythm. The first time it downloads the models (several GB).")
    proc = subprocess.Popen(cmd, cwd=repo, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                            encoding="utf-8", errors="replace", creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if on_proc:
        on_proc(proc)                               # lets the caller stop it (Cancel button)
    tail: list[str] = []
    bar = re.compile(r"(\d+)/(\d+)\s*\[")
    assert proc.stdout is not None
    buf = ""
    try:
        while True:                                     # tqdm redraws its line with \r
            ch = proc.stdout.read(1)
            if ch == "":
                break
            if ch in ("\r", "\n"):
                line = buf.strip()
                buf = ""
                if not line:
                    continue
                tail.append(line[-300:])
                del tail[:-30]
                log("[DiffRhythm] " + line[:300])
                m = bar.search(line)
                if m and on_step:
                    if on_stage:
                        on_stage("render", "Composing the song")
                    on_step(int(m.group(1)), int(m.group(2)))
            else:
                buf += ch
    except BaseException:
        proc.kill()          # Cancel button or an error: never leave the worker running
        raise
    code = proc.wait()
    produced = os.path.join(out_dir, "output.wav")
    if code != 0 or not os.path.exists(produced):
        raise RuntimeError("DiffRhythm failed: " + _dr_error(tail))
    shutil.copyfile(produced, wav_path)
    shutil.rmtree(work, ignore_errors=True)
    with wave.open(wav_path, "rb") as w:
        return w.getnframes() / float(w.getframerate())
