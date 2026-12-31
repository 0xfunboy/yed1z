# Give a character a new motion take

Use a single motion master to test the same action on different actors. The [character worker](STUDIO-3D.md#skeleton-motion-and-review) retargets a numeric SOMA77 archive to the Studio skeleton. For a first check, use a wave. Compare the hand against the shoulder as the arm rises and lowers.

**Already have a compatible NPZ?** Open **Character** in [Studio](STUDIO-OPERATIONS.md#upload-one-motion-take), supply the file as motion and set height in meters. Add an upright humanoid GLB in the documented rest pose or leave it empty to use the keeper. In the animation selector, scrub `Retarget1`. Provide the original motion again when building the offline game. Keep both the motion and rig versions.

**Need to generate a take?** The following procedure uses a separately provisioned CPU kit outside the repository, gateway and editor extension. A chat accepts movement data only. It cannot provide an interpreter, model download, Python object or executable.

## Versions and files

| Component | Fixed source revision |
| --- | --- |
| [NVIDIA Kimodo source](https://github.com/nv-tlabs/kimodo) | `e1c219c99b4b94ba48be1fb6a1cbc64ecee4c954` |
| [SOMA RP v1.2](https://huggingface.co/nvidia/Kimodo-SOMA-RP-v1.2) | `0e3c89024d896064b6851201373f7834784a386b` |
| [Qwen3 Embedding 0.6B](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B) | `97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3` |
| [Encoder integration](https://github.com/ubaada/kimodo-qwen-adapter) | `9d78389a1478e1e622adf80adf9448e449cb5973` |
| [Qwen adapter](https://huggingface.co/ubaada/kimodo-qwen3-0.6b-adapter) | `96a6b9eb31a396d2c3600e874cada0a82a0ea94d` |

Review each model card, source, environment, adapter, asset and license. Keep the NVIDIA model notice and review the [NVIDIA Open Model License](https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/) before further use or distribution.

## Running a take

Use Linux x86-64, a user systemd instance, Bubblewrap, flock, jq and a verified local kit. Reserve spare CPU and at least 8 GiB for the job. Work as a regular account. Set `DELIVERY` to the absolute package root and `JOB` to an existing empty absolute working directory under a private parent with no untrusted writers. Both output directories must be new.

Describe one action in the kit's request. Exactly four fields are accepted.

| Key | Allowed value |
| --- | --- |
| `action` | One printable instruction, at most 512 characters |
| `seed` | Integer from 0 to 2,147,483,647 |
| `frames` | Integer from 30 to 180 |
| `steps` | Integer from 4 to 50 |

Start with the included 90-frame, 12-step sample. At 30 fps this gives three seconds of movement. Preserve that time base during retargeting. Plan a deliberate conversion when matching [24 fps footage](STUDIO-SHOTS.md).

```sh
umask 077
cp "$DELIVERY/samples/Keeper/request.json" "$JOB/request.json"
"$DELIVERY/tools/render-motion" "$JOB/request.json" "$JOB/take"
cp "$JOB/take/motion.npz" "$JOB/motion.npz"
printf '%s\n' '{"version":1,"task":"character","motion":"motion.npz","height":1.814}' > "$JOB/character.json"
node "$DELIVERY/tools/source/ops/studio3d/main.ts" --request "$JOB/character.json" --output "$JOB/actor" > "$JOB/actor-receipt.json"
```

The first command after copying the request produces the motion master. The second worker consumes that master and writes a character with a fifth clip. Compare the file hash against the receipt before reusing a take.

### Handle a stalled or failed take

The launcher verifies checksums and symlink targets, locks its worker and starts an isolated service. Only staged code, models, minimal system libraries and a new output directory are visible. The service has no network access. The watchdog allows 200 seconds, CPU quota is 300%, memory pressure starts at 6 GiB and the ceiling is 8 GiB with swap disabled.

A busy worker returns 75. Check the original job before starting a fresh take in a new directory. No unattended retry is scheduled. The prompt stays in the request. The receipt contains its digest, timings, memory measurements and the output checksum.

## Measured example

Two independent float32 CPU processes returned identical 90-frame archives with SHA-256 `91b9b856a6c0c59334da949091004ab19e21b0ea5d42e6abf726d4021939d6d4`.

| Run | Load | Sample and export | Total inside worker |
| --- | ---: | ---: | ---: |
| Initial | 5.545 s | 10.970 s | 16.515 s |
| Packaged repeat | 5.464 s | 10.920 s | 16.384 s |

Peak process memory reached 5,208,764 KiB. These timings exclude verification, admission and service startup. The exercise covered CPU float32 only, with post-processing disabled.

Both the 1.55 m and 1.814 m skeletons passed Khronos validation without warnings or errors. Three.js read 22 tracks and 90 samples in the fifth clip. The right hand rose above the shoulder from frame 13 through 67, counting from zero. The left stayed below. Two distinct waves include a shorter final return. The gloves have no independent fingers. Inspect hand orientation, foot contact, root motion and prop clearance for each new action.
