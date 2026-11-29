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
        vram_gb = torch.cuda.get_device_properties(0).total_memory / 2**30
        if vram_gb >= 12:
            # The language model is a Qwen3 8B: about 16 GB in bf16, too big for a 16 GB card. Streaming it layer by
            # layer copies all of it over PCIe for every token, which takes far too long for a song. Stored in FP8 it
            # is about 10 GB and stays on the card; each layer is turned back into bf16 when it runs.
            from diffusers.hooks import apply_layerwise_casting
            print("STAGE load Storing the language model in FP8 so it fits on the graphics card", flush=True)
            apply_layerwise_casting(pipe.language_model, storage_dtype=torch.float8_e4m3fn,
                                    compute_dtype=torch.bfloat16, skip_modules_pattern=("lm_head", "norm", "embed"))
        else:
            # Below 12 GB: stream the language model layer by layer (slow). use_stream=True would pin all of it in
            # page-locked RAM, which fails on Windows with "CUDA error: out of memory".
            from diffusers.hooks import apply_group_offloading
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
