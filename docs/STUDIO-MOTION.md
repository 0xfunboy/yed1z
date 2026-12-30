# Offline motion generation and retargeting

This is a private operator workflow. It runs on CPU outside the gateway and the extension. The TypeScript character worker accepts its numeric result as a motion input. It never accepts a path to an interpreter, a model identifier to download, a Python object, or an executable from a chat.

## Versions and files

| Component | Fixed source revision |
| --- | --- |
| [NVIDIA Kimodo source](https://github.com/nv-tlabs/kimodo) | `e1c219c99b4b94ba48be1fb6a1cbc64ecee4c954` |
| [SOMA RP v1.2](https://huggingface.co/nvidia/Kimodo-SOMA-RP-v1.2) | `0e3c89024d896064b6851201373f7834784a386b` |
| [Qwen3 Embedding 0.6B](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B) | `97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3` |
| [Encoder integration](https://github.com/ubaada/kimodo-qwen-adapter) | `9d78389a1478e1e622adf80adf9448e449cb5973` |
| [Qwen adapter](https://huggingface.co/ubaada/kimodo-qwen3-0.6b-adapter) | `96a6b9eb31a396d2c3600e874cada0a82a0ea94d` |

Check each model card, source and license in the private kit. Keep the NVIDIA model notice and review the [NVIDIA Open Model License](https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/) before further use or distribution. Treat every model, adapter, environment and asset as a separate review. The private kit is outside the application repository.

## Running a take

Use Linux x86-64, a user systemd instance, Bubblewrap, flock, jq and a verified private copy of the kit on a host with sufficient spare CPU and at least 8 GiB available for this job. Use a private job parent with no untrusted writers. Set `DELIVERY` to the absolute package root and `JOB` to an existing, empty, absolute private working directory. Work under a regular account. The output directory must be new.

```sh
umask 077
cp "$DELIVERY/samples/Keeper/request.json" "$JOB/request.json"
"$DELIVERY/tools/render-motion" "$JOB/request.json" "$JOB/take"
cp "$JOB/take/motion.npz" "$JOB/motion.npz"
printf '%s\n' '{"version":1,"task":"character","motion":"motion.npz","height":1.814}' > "$JOB/character.json"
node "$DELIVERY/tools/source/ops/studio3d/main.ts" --request "$JOB/character.json" --output "$JOB/actor" > "$JOB/actor-receipt.json"
```

Use the Character recipe with the same NPZ to perform the retarget through a private chat. A GLB primary input must be an eligible humanoid in the documented rest pose. Set the desired height in metres. Inspect `Retarget1` in the animation selector. For the offline game build use the same motion master again. Keep the source motion and rig versions together.

The JSON object accepts exactly four keys. `action` must be a single printable instruction of up to 512 characters, `seed` an integer from 0 to 2,147,483,647, `frames` an integer from 30 to 180 and `steps` an integer from 4 to 50. The output rate is 30 fps. Use one clear physical action per take. Start with the included 90-frame, 12-step sample. A movement master has its own time base. Convert deliberately before combining with 24 fps footage.

The launcher verifies the file hashes and symlink targets, locks its copy of the worker and starts a fresh service with a 200-second watchdog, 300% CPU quota, 6 GiB memory pressure threshold, 8 GiB ceiling and swap disabled. Only the staged code, models, minimal system libraries and a new output directory are visible inside the network-isolated worker. The prompt stays in the operator request. The receipt contains its digest, timing, memory information and the output checksum. A busy worker returns 75. After any failed command inspect the receipt before reuse and start a fresh take in a new directory. No unattended retry is scheduled.

## Measured example

Two independent float32 CPU processes generated the same 90 frames. The first took 16.515 seconds inside the worker, including 5.545 seconds to load and 10.970 seconds for sampling and export. The packaged repeat took 16.384 seconds, including 5.464 and 10.920 seconds respectively. The higher process peak was 5,208,764 KiB. Checksum verification, admission and service startup are outside those timings. Both NPZ files were identical with SHA-256 `91b9b856a6c0c59334da949091004ab19e21b0ea5d42e6abf726d4021939d6d4`. No GPU or quantized inference was measured.

The character worker retargeted the take to 1.55 m and 1.814 m skeletons. Both GLBs passed Khronos validation without warnings or errors. Three.js loaded a fifth clip with 22 tracks and 90 samples. The right hand rose above the shoulder during frames 13 through 67, counting from zero. The left stayed below. Two distinct waves are visible, with a shorter final return. The gloves have no independent fingers. Inspect hand orientation, foot contact, root motion and prop clearance for each new action. Post-processing was off. The take only demonstrates this prompt on these two skeletons.
