# Mountain header photos with Z-Image-Turbo on a Colab T4 (same setup as grimdark-duell/colab/images.py).
# Usage on the VM: python3 colab_mountains.py /content/mtn 4
import sys, os, torch

out = sys.argv[1] if len(sys.argv) > 1 else "/content/mtn"
n = int(sys.argv[2]) if len(sys.argv) > 2 else 4
os.makedirs(out, exist_ok=True)

BASE = ("fine art landscape photograph, jagged dark granite mountain peaks dusted with fresh hoarfrost and powder snow, "
        "snow caught on every rock ledge, blocky fractured rock faces, thick fog and mist rising from the valley and "
        "drifting across the ridges, several mountain ridges receding into the haze, overcast soft diffuse light, "
        "muted desaturated cool grey palette, pale warm grey misty sky, calm and quiet mood, telephoto lens, "
        "extremely detailed, sharp focus, shot on medium format camera")
P = {
    # the text sits top-left, so the ridgeline climbs diagonally from low left to the summit at top right
    "diag": "the mountain ridgeline rises diagonally from low on the far left up to the highest jagged summit near the "
            "top right corner, the upper left of the frame is empty soft fog and pale sky, " + BASE,
    "diag2": "a long sloping mountain ridge climbing from the bottom left corner toward a tall frosted peak on the right "
             "edge, the left side and top left stay open, misty and calm, " + BASE,
}

from diffusers import ZImagePipeline
dt = torch.bfloat16
pipe = ZImagePipeline.from_pretrained("Tongyi-MAI/Z-Image-Turbo", torch_dtype=dt)
pipe.transformer.enable_layerwise_casting(storage_dtype=torch.float8_e4m3fn, compute_dtype=dt)
pipe.enable_model_cpu_offload()
pipe.vae.enable_tiling()

for name, prompt in P.items():
    for s in range(n):
        img = pipe(prompt, num_inference_steps=9, guidance_scale=0.0, height=768, width=1344,
                   generator=torch.Generator("cpu").manual_seed(200 + s)).images[0]
        p = f"{out}/{name}_{s}.png"
        img.save(p)
        print("saved", p, flush=True)
print("IMAGES_DONE")
