"""HeartMuLa worker: runs in its own environment (heartlib from github.com/HeartMuLa/heartlib, Apache 2.0), started by
music_engines.generate_heartmula with the path of a JSON request. Prints progress lines; writes a WAV file (48 kHz).

Request: {"tags", "lyrics", "seconds", "seed", "out", "ckpt", "low_vram", "cfg_scale", "temperature", "topk"}.
Checkpoints as the heartlib README lays them out: HeartMuLaGen (tokenizer, gen_config) in ckpt, the 3B model in
ckpt/HeartMuLa-oss-3B, the codec in ckpt/HeartCodec-oss; downloaded from Hugging Face on the first song."""
import json
import os
import sys

# the README recommends these two for music generation
PARTS = [("HeartMuLa/HeartMuLaGen", ""), ("HeartMuLa/HeartMuLa-oss-3B-happy-new-year", "HeartMuLa-oss-3B"),
         ("HeartMuLa/HeartCodec-oss-20260123", "HeartCodec-oss")]


def ensure_checkpoints(ckpt: str) -> None:
    from huggingface_hub import snapshot_download
    need = [os.path.join(ckpt, "tokenizer.json"), os.path.join(ckpt, "gen_config.json"),
            os.path.join(ckpt, "HeartMuLa-oss-3B"), os.path.join(ckpt, "HeartCodec-oss")]
    if all(os.path.exists(p) for p in need) and os.path.exists(os.path.join(ckpt, "complete.txt")):
        return
    print("STAGE load Downloading HeartMuLa from Hugging Face (several GB, only the first time)", flush=True)
    for repo, sub in PARTS:              # files already complete are kept, an interrupted download continues
        print(f"[models] {repo}", flush=True)
        snapshot_download(repo_id=repo, local_dir=os.path.join(ckpt, sub) if sub else ckpt)
    with open(os.path.join(ckpt, "complete.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(r for r, _ in PARTS) + "\n")


def main() -> int:
    with open(sys.argv[1], encoding="utf-8") as f:
        req = json.load(f)
    import torch
    if not torch.cuda.is_available():
        print("ERROR: HeartMuLa needs an NVIDIA graphics card with CUDA.", flush=True)
        return 1
    ensure_checkpoints(req["ckpt"])
    torch.manual_seed(int(req.get("seed", 0)))        # the pipeline samples with torch: a seed repeats a song
    from heartlib import HeartMuLaGenPipeline
    print("STAGE load Loading HeartMuLa", flush=True)
    dev = torch.device("cuda")
    pipe = HeartMuLaGenPipeline.from_pretrained(
        req["ckpt"], device={"mula": dev, "codec": dev},
        dtype={"mula": torch.bfloat16, "codec": torch.float32},
        version="3B", lazy_load=bool(req.get("low_vram", True)))
    print("STAGE render Composing the song", flush=True)
    with torch.no_grad():
        pipe({"lyrics": req["lyrics"], "tags": req["tags"]},
             max_audio_length_ms=int(float(req["seconds"]) * 1000), save_path=req["out"],
             topk=int(req.get("topk", 50)), temperature=float(req.get("temperature", 1.0)),
             cfg_scale=float(req.get("cfg_scale", 1.5)))
    print("DONE", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
