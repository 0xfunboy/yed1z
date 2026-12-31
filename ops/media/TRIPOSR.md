# Reconstruct a prop from one image

Choose **Prop from image** in [Studio](../../docs/STUDIO-OPERATIONS.md) to prepare a model for further editing. The `triposr` generator handles `mesh.from_image` on CPU using the [official CLI](https://github.com/VAST-AI-Research/TripoSR/blob/107cefdc244c39106fa830359024f6a2f1c78871/run.py) and [TripoSR](https://huggingface.co/stabilityai/TripoSR/tree/5b521936b01fbe1890f6f9baed0254ab6351c04a). The [MIT license](https://github.com/VAST-AI-Research/TripoSR/blob/107cefdc244c39106fa830359024f6a2f1c78871/LICENSE) accompanies code and weights. Keep it with the software. The vision module uses the [DINO configuration](https://huggingface.co/facebook/dino-vitb16/blob/f205d5d8e640a89a2b8ef0369670dfc37cc07fc2/config.json) under [Apache-2.0](https://github.com/facebookresearch/dino/blob/main/LICENSE). The TripoSR checkpoint already contains vision weights.

## Prepare one view

1. Center one complete object in a PNG, JPEG or WebP. Use a neutral gray background or a transparent PNG for precise edges. Existing alpha is preserved. Hidden surfaces are estimates, so check the reverse side before approval.
2. On a near-uniform opaque background, the worker replaces only border-connected background with gray. Enclosed highlights survive. It may suppress a small side shadow on light ground beneath a colored object. Check for lost low-saturation details.
3. For an isolated subject the crop preserves aspect ratio, filling 85% of the longer side of a gray 512 × 512 canvas. See the [framing reference](https://github.com/VAST-AI-Research/TripoSR/blob/107cefdc244c39106fa830359024f6a2f1c78871/tsr/utils.py). Complex scenes, weak contrast or neutral gray retain their framing. Preparation is deterministic and uses no additional weights.

## Check the result

The image drives reconstruction. The manifest records prompt and seed for provenance. `target_polygons` controls marching cubes resolution from 32 to 192 cells per side. Surface complexity determines the final count. The embedded Y-up GLB contains smooth normals and a PNG interpolating predicted vertex colors. Each triangle has a separate UV island. Linear filtering without mipmaps prevents bleeding.

Use [mesh preparation](../../docs/STUDIO-3D.md) to check components and prepare a game variant. For simple bending, `sprite-rig` accepts a job ID from the same chat. Four bones run along Y. Each vertex blends two neighbors according to height. Anatomical articulation requires a different rig.

## Provision the isolated environment

Place `tripo/` beside the worker bundle. Keep its files private.

- **source/** holds a clean VAST-AI-Research/TripoSR checkout at `107cefdc244c39106fa830359024f6a2f1c78871`.
- **venv/** uses CPython 3.11.18 managed by uv 0.13.15 and [PyTorch 2.8.0+cpu for Linux x86_64](https://download-r2.pytorch.org/whl/cpu/torch-2.8.0%2Bcpu-cp311-cp311-manylinux_2_28_x86_64.whl#sha256=cb06175284673a581dd91fb1965662ae4ecaba6e5c357aa0ea7bb8b84b6b7eeb). Follow [requirements.txt](https://github.com/VAST-AI-Research/TripoSR/blob/107cefdc244c39106fa830359024f6a2f1c78871/requirements.txt). Gradio serves the demo only. Pin NumPy 1.26.4, OpenCV headless 4.11.0.86, scikit-image 0.24.0, huggingface-hub 0.17.3 and rembg 2.0.61 with CPU runtime in `cli-requirements.txt`. The CLI imports rembg even with background removal disabled.
- **torchmcubes/** contains the [MPL-2.0 source](https://github.com/tatsy/torchmcubes/tree/a9ac95aa329957ba646e7bb057f825f5dfa77f38). Install PyTorch, scikit-build-core and pybind11 first. Run `uv pip install --python venv/bin/python --no-build-isolation ./torchmcubes` to match the PyTorch ABI. Save `uv pip freeze` output in `packages.txt`.
- **weights/** contains `model.ckpt` and `config.yaml`. Resolve `source/resolve/revision/file` with [tripo-weights.json](tripo-weights.json). Verify length and SHA-256 before activation.
- **hf/hub/models--facebook--dino-vitb16/snapshots/REVISION/config.json** holds only the DINO configuration. Write its full revision to `hf/hub/models--facebook--dino-vitb16/refs/main` without a trailing newline.

The [worker](README.md) runs `run.py` with local weights, CPU, background removal disabled and an offline Hugging Face cache. CUDA, HIP and ROCr stay hidden. Each job has isolated files and scratch space. Cancellation stops the child before cleanup. CPU jobs leave `peak_vram_mb` null.
