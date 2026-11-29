"""MiniMax-Music3 worker: runs in its own environment (diffusers from the commit the model card names), started by
music_engines.generate_minimax3 with the path of a JSON request. Prints progress lines; writes a WAV file.

Request: {"prompt", "lyrics", "seconds", "seed", "out", "low_vram"}.
Model card: https://huggingface.co/MiniMaxAI/MiniMax-Music3 (ModularPipeline, bf16; group offloading of the language
model "only needed below ~22 GB of VRAM", slower but fits 8 GB)."""
import json
import sys

MODEL = "MiniMaxAI/MiniMax-Music3"


def main() -> int:
    with open(sys.argv[1], encoding="utf-8") as f:
        req = json.load(f)
    import soundfile as sf
    import torch
    from diffusers import ComponentsManager, ModularPipeline

    if not torch.cuda.is_available():
        print("ERROR: MiniMax-Music3 needs an NVIDIA graphics card with CUDA.", flush=True)
        return 1
    print("STAGE load Loading MiniMax-Music3 (the first time it downloads the model, many GB)", flush=True)
    manager = ComponentsManager()
    manager.enable_auto_cpu_offload(device="cuda")
    pipe = ModularPipeline.from_pretrained(MODEL, components_manager=manager)
    print("STAGE load Loading the model into memory", flush=True)
    pipe.load_components(dtype=torch.bfloat16)
    if req.get("low_vram", True):
        from diffusers.hooks import apply_group_offloading
        # use_stream=True pins the whole language model (~17 GB) in page-locked RAM; on Windows with 32 GB that
        # fails with "CUDA error: out of memory" (seen on an RTX 5060 Ti 16 GB). Without streams nothing is pinned:
        # a little slower, but it fits.
        print("STAGE load Spreading the language model between RAM and graphics card", flush=True)
        apply_group_offloading(pipe.language_model, onload_device=torch.device("cuda"),
                               offload_type="leaf_level", use_stream=False)
    print("STAGE render Composing the song", flush=True)
    audio = pipe(
        prompt=req["prompt"],
        lyrics=req["lyrics"],
        audio_duration=float(req["seconds"]),
        generator=torch.Generator("cuda").manual_seed(int(req.get("seed", 0))),
        output="audios",
    )[0]
    sf.write(req["out"], audio.T.float().cpu().numpy(), pipe.sampling_rate)
    print("DONE", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
