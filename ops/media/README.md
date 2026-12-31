# Configure a media worker

A gateway can run generation and reconstruction on a separate machine. Each job opens one noninteractive SSH session and holds a shared engine lock. ComfyUI listens on temporary loopback only, with custom nodes and external services disabled. The coordinator retains approved artifacts. Temporary files, databases and results disappear from the worker on completion.

| Goal | Use |
| --- | --- |
| Generate, edit or tile images | The [model inventory](weights.json) and workflows below |
| Reconstruct a mesh from a picture | [TripoSR on CPU](TRIPOSR.md) |
| Extrude a silhouette | The `sprite-extrude` profile with a transparent PNG |
| Finish geometry or footage on the gateway | [Studio CPU configuration](../../docs/STUDIO-OPERATIONS.md#private-settings-and-upgrade-from-rc18) |

## Private configuration and upgrade

1. **Drain the queue.** Check execution and recovery reservations. Preserve the existing worker directory and the actual `runtime.lock` inode. A replacement file with the same name can break mutual exclusion between the engine, worker and idle probe.
2. **Verify the machine independently.** Install a regular `worker-host` file beside `run.mjs`. Write only the approved local hostname reported by the OS, optionally followed by one newline. Set mode 0600 under the worker account. Keep it outside Git and stable between launches.
3. **Check ownership.** The engine and worker share a service account. Protect all parent directories. The worker rejects identity or lock files with symlinks, multiple hard links, foreign owners or group or world write access. Resolve ownership discrepancies before proceeding.
4. **Configure the gateway.** Set `YED1Z_MEDIA_HOST` to the approved alias with a pinned host key and batch authentication. Set `YED1Z_MEDIA_DIR` to the absolute worker directory containing the existing lock. Review the [separate bridge alias](../../docs/STUDIO-OPERATIONS.md#private-settings-and-upgrade-from-rc18). Job input cannot choose the host, executable or directory.
5. **Check contention.** Run the tests below in isolation. When idle, submit one authorized gateway job. Confirm only its owner can read the receipt. Run the independent idle probe after cleanup. Keep the prior worker available for rollback without moving the lock.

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

The [SSH client](../../src/media/worker.ts) sends one `WorkerPayload` JSON line and holds stdin open. EOF cancels the job. The worker emits `progress` lines followed by `outputs`, `metrics` and `host`. Filenames and base64 data use separate fields. Cancellation and errors exit nonzero.

| Check | Behavior |
| --- | --- |
| Admission | The coordinator shares a lifecycle mutex with Qwen and DeepSeek. The worker verifies hostname, takes the Linux lock before reading input and checks engine and GPU availability before inference. The open descriptor passed to `flock` remains held through cleanup and exit, even after the helper child exits. |
| Deadline | Twelve hours per job, one hour of inactivity including CPU jobs, two minutes for ComfyUI startup. Actual phase or sampling changes reset inactivity even if the rounded percentage stays constant. Duplicate events and polling do not. |
| Memory | On integrated graphics the peak measures the increase in combined `mem_info_vram_used` and `mem_info_gtt_used` in MiB from baseline. A 200 ms interval can miss brief peaks. The CUDA field stays null on ROCm. |
