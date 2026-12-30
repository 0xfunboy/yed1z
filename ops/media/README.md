# Remote media executor

The gateway starts one job per noninteractive SSH session. ComfyUI listens only on a temporary loopback port. Custom nodes and external services are disabled. The worker removes temporary inputs, database files and outputs when the job ends. The coordinator retains the approved artifacts. See [TripoSR](TRIPOSR.md) for CPU reconstruction and upright rig constraints. The `sprite-extrude` profile extrudes a transparent PNG silhouette. These jobs share the same channel and lock as image generation.

## Private configuration and upgrade

1. Drain jobs through gateway admission. Confirm there are no outstanding execution or recovery reservations. Preserve the existing worker directory and the shared `runtime.lock` inode. The file coordinates media jobs with the distributed engine and the recovery probe. Deleting, rotating or replacing it can break mutual exclusion.
2. On the vetted worker, verify the host identity independently. Install a regular file named `worker-host` in the same private directory as `run.mjs`. Its only content is the approved local hostname reported by the OS, optionally followed by a newline. Set mode 0600 and use the worker account as owner. Do not copy this file into a source tree or generate it automatically at every launch.
3. Keep the directory and its parents trusted. The worker rejects symbolic links, multiple hard links, foreign owners and group or world write access on the identity and lock files. Ensure the private location is shared by the engine and worker under the same service account. If their ownership disagrees, stop the upgrade and investigate the existing installation.
4. Configure `YED1Z_MEDIA_HOST` and `YED1Z_MEDIA_DIR` on the gateway. The alias must use a pinned host key and batch authentication. The absolute directory must identify the worker directory that contains the existing lock. Review [the complete private settings](../../docs/STUDIO-OPERATIONS.md#private-settings-and-upgrade-from-rc18), including the separate bridge alias. No job input may supply the host, executable or directory.
5. Check contention with the automated tests below in a temporary directory. Validate the installed bundle using an authorized gateway job when the node is idle. Check that the job receipt is readable only by the owner and that the independent idle probe succeeds after cleanup. Keep the previous worker for rollback without moving the shared lock.

## Model provenance

[ComfyUI v0.49.0](https://github.com/Comfy-Org/ComfyUI/tree/81ede5430d11d1b4020e8bf0d84fbf990896696e) uses GPL-3.0. The TypeScript graphs follow the official [distilled Klein 4B](https://github.com/Comfy-Org/workflow_templates/blob/23dd4fc5555b51eaf5adf73e70e5110b7d7dfa62/templates/image_flux2_klein_text_to_image.json) and [Qwen Edit 2511 without LoRA](https://github.com/Comfy-Org/workflow_templates/blob/23dd4fc5555b51eaf5adf73e70e5110b7d7dfa62/templates/image_qwen_image_edit_2511.json) workflows. Texture mode enables wrapping on both axes for the model and VAE. Edit mode uses the requested resolution and crops the first reference when the aspect ratio changes.

The [Black Forest Labs](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B), [Qwen](https://huggingface.co/Qwen/Qwen-Image-Edit-2511) and [Wan](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B) model cards list Apache-2.0. Compatible distributions come from [Klein 4B](https://huggingface.co/Comfy-Org/Flux-2-Klein-4B), [Qwen Edit](https://huggingface.co/Comfy-Org/Qwen-Image-Edit), [Qwen Image](https://huggingface.co/Comfy-Org/Qwen-Image) and [Wan 2.2](https://huggingface.co/Comfy-Org/Wan-2.2). The [weight inventory](weights.json) records the expected paths, revisions and SHA-256 digests.

The [hybrid 5B workflow](https://docs.comfy.org/tutorials/video/wan/wan2_2) accepts an optional starting image and writes original PNG frames to the job directory. Once the GPU is free, FFmpeg produces silent H.264 MP4 and optional Theora OGV files. The worker verifies codec, dimensions and duration with ffprobe. The optional PNG archive uses Info-ZIP and limits width times height times frame count to 16,900,000 pixels.

## Runtime prerequisites

The private directory contains the pinned `ComfyUI` checkout, `venv` with Python 3.14 and PyTorch for ROCm 10 gfx1151, `models` and Node dependency `sharp`. The reference installation isolated the existing ROCm environment in a new virtual environment, excluded vLLM and installed `ComfyUI/requirements.txt`. Preserve the exact Python inventory in the private `packages.txt`. Provision the worker Node dependencies with `npm ci --ignore-scripts` using this directory’s two package manifests.

The worker uses a private `ROCM_PATH` for `libamd_smi.so`. Triton HIP compilation requires GCC and matching Python headers. The reference Ubuntu package `libpython3.14-dev=3.14.4-1ubuntu0.2` had SHA-256 `6f2e99c80311934d0a031bb12fe2faca684b05e5b6bb225fe9a07a5c05fdb3da`. It was downloaded with `apt-get download` and extracted with `dpkg-deb -x` under `support/`. Only ComfyUI receives the corresponding `CPATH`.

The reference Ubuntu FFmpeg 8.0.1-3ubuntu2 packages and their required libraries were extracted locally. Keep the package inventory and `SHA256SUMS` under `ffmpeg/debs/`. Binaries under `ffmpeg/usr/bin` use `ffmpeg/usr/lib/x86_64-linux-gnu`. The build includes libx264, libtheora and libvorbis. ZIP export requires Info-ZIP 3.0.

Restore an approved weight from `source/resolve/revision/file` using the pinned registry values. Verify file size and SHA-256 before renaming a partial download. Preserve the relative layout beneath `split_files/` in `models/`. Before inference the worker checks the ComfyUI revision and checkout state and hashes new or changed weights. Cached checks bind to device, inode, size, modification time and change time.

## Build and verification

Install the matching `sharp` declarations under `ops/media/node_modules` to type-check this optional component. From the gateway checkout, the following commands test the code and build the worker bundle. Install `run.mjs` as an owner-only executable in the private worker directory with a relative `run` symlink pointing to it. The standalone worker uses the system Node 22 interpreter at `/usr/bin/node`. The coordinator has a separate Node version requirement.

```bash
node_modules/.bin/tsc --project ops/media/tsconfig.json
node --test ops/media/*.test.ts
node_modules/.bin/esbuild ops/media/run.ts --bundle --platform=node --format=esm --target=node22 --external:sharp --outfile=run.mjs
```

## Protocol and limits

The [SSH client](../../src/media/worker.ts) sends one JSON line containing `WorkerPayload` and keeps stdin open. EOF cancels the job. The executor emits JSON lines with `progress`, followed by `outputs`, `metrics` and `host`. Filenames and base64 payloads are separate fields. Cancellation and errors result in a nonzero exit code.

Each job has a twelve-hour deadline and a one-hour inactivity timeout. Real phase changes and sampling progress reset the idle clock, even when the displayed rounded percentage remains unchanged. Duplicate events and status polling do not reset it. CPU jobs use the same inactivity deadline. ComfyUI startup has a separate two-minute deadline.

The coordinator shares a lifecycle mutex with Qwen and DeepSeek. The worker verifies its local hostname and acquires the Linux file lock before reading any job. The helper passes an open descriptor to `flock` and retains that descriptor through cleanup and process exit. This keeps the lock in effect after the helper child exits. The worker also checks engine and GPU availability before starting inference.

On the integrated GPU, the peak records the increase in combined `mem_info_vram_used` and `mem_info_gtt_used` in MiB against the baseline. Sampling every 200 ms may miss shorter spikes. The CUDA field is null on ROCm.
