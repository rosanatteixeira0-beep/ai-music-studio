"""DJ page: an AI beat grid for a whole song with Beat This! (CPJKU, ISMIR 2024; code and weights MIT).

Beat This! finds beats and downbeats (beat 1 of each bar) directly with a transformer, without the usual DBN
post-processing, and stays accurate across very different music. The DJ page uses its grid instead of its own
measurement when the engine "Beat grid (Beat This!)" is installed (Settings → AI Engines).
"""
from __future__ import annotations

import threading

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter()

_model = None
_lock = threading.Lock()


class BeatsRequest(BaseModel):
    path: str


def _load():
    global _model
    with _lock:
        if _model is None:
            try:
                import torch
                from beat_this.inference import Audio2Beats
            except ImportError as e:
                raise HTTPException(503, f"Beat This! is not installed ({e}): Settings → AI Engines → "
                                         "Beat grid (Beat This!), then Install selected.") from e
            device = "cuda" if torch.cuda.is_available() else "cpu"
            # the checkpoint (about 78 MB) downloads on first use
            _model = Audio2Beats(checkpoint_path="final0", device=device, dbn=False)
        return _model


def beat_grid(path: str) -> dict:
    import os
    import numpy as np
    if not os.path.exists(path):
        raise HTTPException(400, f"File not found: {path}")
    from api.routes.stems import read_audio
    audio, sr = read_audio(path)                         # (channels, samples)
    mono = audio.mean(axis=0).astype(np.float32)
    beats, downbeats = _load()(mono, sr)
    beats = [round(float(b), 4) for b in beats]
    downbeats = [round(float(d), 4) for d in downbeats]
    bpm = None
    if len(beats) > 8:
        bpm = round(60.0 / float(np.median(np.diff(beats))), 2)
    return {"engine": "beat_this", "bpm": bpm, "beats": beats, "downbeats": downbeats}


@router.post("/beats")
def beats(req: BeatsRequest):
    return beat_grid(req.path)


@router.get("/beats/available")
def available():
    try:
        import beat_this  # noqa: F401
        return {"available": True}
    except ImportError:
        return {"available": False}
