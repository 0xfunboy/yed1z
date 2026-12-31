# YED1Z Studio • From a brief to a reviewed delivery

Build a playable scene, finish a film shot or prepare a model for an artist. Studio records each stage against a conversation and lets you approve the assets that go into the next stage. A finished job includes files and a receipt with their sizes and hashes.

[Choose a recipe](#recipes-and-operating-assumptions) · [Integrate a client](#api-for-authorized-clients) · [Recover work](#state-quotas-and-recovery) · [Configure a server](#private-settings-and-upgrade-from-rc18)

## Start a production

Try **Game** first. With CPU finishing enabled, it produces a self-contained [browser game and Godot project](STUDIO-3D.md) using the supplied sample assets. No model download or graphics device is required for this exercise.

1. **Check the context.** Open a private conversation on the intended server in the browser or VS Code. Confirm the account, project and chat. Check the mapped workspace if you intend to export there. Your text model and your media permissions are separate choices.
2. **Open the controls.** Type `/studio` in the composer. Select **Game**, enter a short brief and leave intermediate review on. The server offers only eligible tools. Check the selected model ID and record the seed. The brief labels the job. The sample geometry and camera follow authored controls. For a new design, provide an asset or start with **Concept**.
3. **Review the prop.** Enlarge the preview and check scale, material and silhouette. Approve this version only if you would use it in the final game. If an input is wrong, start another plan from the last acceptable result.
4. **Review the actor.** Play the clips and check hand contact and clearance. Approve the actor to start assembly. If assembly fails, the earlier outputs remain available. Inspect the error and retry just the failed stage once its outcome is known.
5. **Keep the result.** Open the completed job, compare the receipt with the download and retain the version in the library. Export the manifest and files before clearing history or deleting the project. Verify every hash after copying. Workspace writes still require permission, including conflict resolution when a file exists.

### Recipes and operating assumptions

Use a prior result from the same chat or upload files on a supported single stage. Confirm usage rights first. The combined local input limit is **5 MiB before base64 encoding**. The HTTP envelope has a separate cap. For larger sources, reference an existing result or use an approved single-stage import. Plans cannot supply disk paths, credentials or URLs.

| Choice | Sequence | Source and deliverable |
| --- | --- | --- |
| Game | Prepare prop, animate humanoid, assemble game | Optional GLB prop. Original keeper for the actor. Two review points and a playable Web and Godot ZIP |
| Unreal Engine | Prepare prop, animate humanoid, assemble UE 5.8 project | Two reviews and a [source ZIP](UNREAL-PLAN.md) with adjacent GLBs. Native build and playtest are separate |
| Unreal Engine with local files | Generate a UE 5.8 source project | Optional GLB prop and character, prop PNG material, SOMA NPZ or GLB motion |
| Concept | Generate image, reconstruct with TripoSR, prepare prop | New image and a self-contained GLB with prepared material |
| Prop from image | TripoSR, prepare prop | Approved image and a prepared GLB |
| Sprite | Extrude silhouette, rig | PNG with silhouette. This is a separate sprite workflow |
| Prop | Prepare mesh | Optional GLB and material PNG. Inspect parts and seams |
| Character | Create humanoid rig and bake clips | Optional standing GLB, material PNG and motion GLB or numeric NPZ. Preview a named clip |
| Shot | Render or reframe | Procedural gauge, a still or a silent working plate. Choose the integer frame range and camera |
| VFX | Composite | Optional overlay PNG, mask and depth. Use a fixed camera when tracking |
| Video 4 s | Wan, trim and composite | Generate 97 frames, deliver the first 96 at 24 fps |
| Video 5 s | Two Wan clips, montage | Generate 61 frames twice and use 60 from each. Deliver exactly 120 frames |
| Image | Local image generation | Choose a supported resolution and inspect the actual image |
| Edit | Local image editing | Start from an approved image and preserve its original |
| Material | Local texture generation | Inspect repetition and use the accepted tile in the next asset stage |

### Choose the right execution path

| Stage | What to expect |
| --- | --- |
| CPU finishing | Jobs run one at a time in a separate scheduling group, without network, GPU or provider calls. Use [3D](STUDIO-3D.md), [shots and VFX](STUDIO-SHOTS.md) or [Unreal](UNREAL-PLAN.md). |
| Remote generation | Studio selects the first eligible authorized model. Submission requires a compatible model. A background stage on a shared engine needs the expected Gufo profile and spare capacity. If switching profiles would be necessary, Studio defers the stage. Retry explicitly. Foreground generation retains its existing activation rules. |
| Artist-directed game | Prepare and retain a prop and actor separately. Pass the prop as primary input and the actor as `character`. The scene rebuilds the rig from the actor geometry. Pass the original [motion master](STUDIO-MOTION.md) again through the CLI for a custom take. The play sequence uses the four authored clips. Inspect additional takes in the editor. |

## API for authorized clients

Use the authenticated gateway client and identifiers from its current session. Replace `CURRENT_CHAT` and generate a fresh random `requestId` for each new production. If a response is lost, resend the **identical body and request ID**. Reusing the ID with a different body fails. Removing a plan leaves its identifier reserved while receipts survive.

### Schedule a game with two reviews

`POST /api/studio/plans` accepts an ordered list of one to eight stages. The following example pauses twice. The named inputs resolve to output index zero by default.

```json
{
  "conversationId": "CURRENT_CHAT",
  "requestId": "lantern_trial_0001",
  "steps": [
    {"id":"prop","type":"mesh.prepare","modelId":"studio-asset","prompt":"Ceramic tide gauge","seed":91,"review":true},
    {"id":"hero","type":"character.animate","modelId":"studio-character","prompt":"Harbour keeper","seed":92,"review":true},
    {"id":"scene","type":"scene.game","modelId":"studio-game","prompt":"Lantern Quay","input":{"stageId":"prop"},"auxiliary":{"character":{"stageId":"hero"}}}
  ]
}
```

### Request a four-second layered shot

The camera moves toward the gauge over 96 frames. The leaf crosses the foreground. See [shot delivery](STUDIO-SHOTS.md#reopen-the-master) for the channels and how to reconstruct a frame.

```json
{
  "conversationId": "CURRENT_CHAT",
  "requestId": "ceramic_trial_0001",
  "steps": [
    {"id":"gauge","type":"shot.render","modelId":"studio-shot","prompt":"Tide gauge on a tiled table","seed":1230,"width":512,"height":320,"params":{"frames":96,"camera":"push","foreground":"leaf","master":true}}
  ]
}
```

### Connect earlier work

- **Reuse an asset.** Replace a stage reference with `{"jobId":"APPROVED_JOB","index":0}`. Select the correct file index and MIME type from the receipt.
- **Join footage.** Put two references in `cuts`. Specify `startFrame` and `frames` on each cut. Set `params.frames` to their sum.
- **Composite effects.** Use `shot.vfx` with `studio-vfx`. Put a guide in `auxiliary` or select `"auto"` for `params.depth` or `params.mask`. Depth needs a plate. Segmentation needs an overlay. Choose only one source for each guide.

### Read and update jobs

| Route | Contract |
| --- | --- |
| `GET /api/studio/plans?conversationId=…` | Plans visible to this owner in the current revision, newest updates first |
| `GET /api/studio/plans/{id}` | Read state, position, version, attempts and per-step job identifiers |
| `POST /api/studio/plans/{id}/approve` | Submit `{"version":CURRENT_VERSION}` to accept the reviewed output after its digest has been checked again |
| `POST /api/studio/plans/{id}/retry` | Same version format. Retry a failed stage only after reconciling its last receipt |
| `POST /api/studio/plans/{id}/cancel` | Stop pending work and request cancellation of the active child |
| `POST /api/studio/plans/{id}/remove` | Remove a completed or cancelled plan from the list. Existing job receipts and retained outputs remain separate |
| `POST /api/media` | A single job can take uploaded files. Use `background:true` for Studio admission and a single file per input role |
| `GET /api/media/{jobId}` | Read the authorized job and exact filenames, lengths and SHA-256 values |
| `GET /api/media/{jobId}/files/{name}` | Fetch the verified file through the same authenticated session |
| `POST /api/media/{jobId}/retain` | Set `{"retain":true}` to keep a completed job, or false to make it temporary |
| `DELETE /api/media/{jobId}` | Remove an eligible temporary job. Other plans may still need it. Preserve all required source jobs |

### Upload one motion take

Use `POST /api/media` with the current conversation ID, a prompt, `type:"character.animate"`, `modelId:"studio-character"` and `background:true`. In `auxiliary.motion` supply `name` and plain `base64` without a data URL prefix. Omit the primary input to animate the sample keeper. For another character put the primary input in `inputs`. A direct upload is a single job. If its response is lost, inspect the job list before resubmitting. Only plans have the request ID contract above.

## State, quotas and recovery

A plan belongs to one owner, project, conversation and history revision. A model change, missing input, lost role, changed project or invalid digest stops the dependent stage. To branch, submit a new plan from the first changed stage using accepted job references. Approvals apply only to the reviewed revision.

| Limit | Budget |
| --- | --- |
| Per user | Four running plans, 128 listed plans. Approval and retry consume running capacity. |
| Per plan | One to eight stages. Each stage allows eight attempts. |
| Pending job | Reserve up to 64 MiB for output in addition to materialized inputs. |
| Temporary results | 1 GiB per owner. Eligible for cleanup after eight days. |
| Retained library | 128 files and 512 MiB per owner. |
| Total admission | 4,608 MiB including concurrent pending outputs and materialized inputs. Keep a further 1 GiB free for scratch files. |

**After an interruption**, inspect the receipt for the attempt recorded before dispatch. The coordinator reconciles interrupted work against that receipt. If execution is uncertain, investigate the original worker before issuing another command. Creating a second plan could repeat an external action.

**Before deletion**, export valuable assets. Retention protects against routine expiry. Owner deletion, history replacement and project deletion can invalidate retained assets. First make a retained job temporary to delete it individually. Active or uncertain media blocks project deletion. Committed removals use a durable cleanup list.

**For a restore drill**, capture the media bytes and matching receipts together. A database refresh alone cannot recover new files. Restore to a disposable namespace without provider credentials. Check SQLite integrity, ownership, length and digest of every retained output. Retrieve a file as the owner and verify denial for a second identity. Confirm there was no automatic replay or imported browser sign-in. Keep the prior verified point on any mismatch.

## Private settings and upgrade from RC18

Store settings in the protected configuration of the indicated process. Verify host keys independently. Keep addresses, aliases, hostnames, IDs, secrets and installation paths outside Git and user plans. The example topology lists roles, labels and link types. To supply `nodes[].host` and `links[].address` privately, configure each complete array.

| Process | Private setting | Required checks |
| --- | --- | --- |
| Dual Strix node bridge | `YED1Z_STRIX_PEER_HOST` | Required for `dual-strix-v1`. Set the operator-approved SSH alias for the second rank before upgrading the bridge. A missing or malformed alias prevents a valid two-rank sample and blocks admission. Check both ranks, pressure and available capacity through the authenticated load endpoint. See the admission contract. |
| Gateway | `YED1Z_MEDIA_REGISTRY` | Existing reviewed inventory file. This enables the media service and is also required for CPU finishing. |
| Gateway | `YED1Z_MEDIA_HOST`, `YED1Z_MEDIA_DIR` | Required together for remote generation. Supply the reviewed worker alias and the absolute worker directory containing `run` and the existing shared `runtime.lock`. Missing or invalid values hide remote models. A previously interrupted job still holds the scheduling reservation until the original worker can be verified idle. |
| Remote media worker | `worker-host` file | Provision the approved hostname beside the worker bundle before upgrading the worker. Follow the [worker installation procedure](../ops/media/README.md). Preserve the same lock directory and inode throughout an upgrade. |
| Gateway | `YED1Z_STUDIO_CPU=1` | Enables the CPU operators when the registry and verified runtime are configured. Omit the switch to disable them. |
| Gateway | `YED1Z_STUDIO_CPU_USERS` | Optional trial scope. Enter one to 128 distinct internal user IDs separated by commas without spaces. Each ID begins with `usr_` and continues with 32 lowercase hexadecimal digits. Omission retains access for the eligible inference team. An empty value, duplicate, wildcard or malformed ID disables CPU finishing for this process. |

The two SSH aliases are configured independently. Each accepts 1–63 ASCII letters, digits, underscores or hyphens and must start with a letter or digit. The worker directory accepts at most 512 characters. Each component starts with an ASCII letter, digit or underscore and contains up to 100 letters, digits, underscores, dots or hyphens. Use a canonical path without a trailing slash. Confirm the directory matches the one used by the shared engine lock. Never switch aliases or paths to clear an uncertain job.

The CPU scope further restricts existing role and inference team checks. The gateway applies it to the model directory, direct CPU jobs and every plan route, including approval and retry. A user outside the scope retains ordinary authorized access to standalone remote generators and their own previous media receipts. No scope can grant a viewer access. Wait for active stages to finish and resolve outstanding reviews before changing the scope. Restart the gateway to apply changes.

## Installation and rollback

### Prepare a private runtime

1. Compare package checksums against a trusted receipt. Check the source revision, runtime digest, VSIX and rollback rehearsal. Stage the complete runtime in a fresh directory. Preserve the previous build.
2. Use Linux x86-64, Node 24.24.0 or a newer 24.x, Bubblewrap, prlimit and private temporary storage. Check user namespaces under the service identity. Run workers unprivileged.
3. Keep the reviewed registry and team settings. Use a scoped trial on a shared gateway. For film, set `YED1Z_SHOT_BIN` to the canonical absolute directory with both [approved tools](STUDIO-SHOTS.md#installation-and-verification-for-operators). Add `YED1Z_SHOT_DEPTH_DIR` only for the complete four-file vision kit. Manual guides need only the film tools. Omit both variables for geometry alone. The gateway never fetches weights.
4. Use regular runtime files owned by root or the service account, trusted parents and no group or world write access. Verify the expected runtime digest. Asset integrity or ownership failures disable CPU finishing at startup. Inspect the log and authorized inventory for `studio-asset`, `studio-character`, `studio-game` and `studio-unreal`. Expect `studio-shot` and `studio-vfx` with the film tools installed.

### Check the trial and switch versions

- **Inside the trial**, test a game with two approvals, a camera master, cancellation, retention and recovery in an isolated project. Compare web and extension digests, test small and large views and record artist and operator acceptance. Blender, Godot, interchange and Kimodo remain separate tools.
- **Outside the trial**, use a second eligible account to confirm that CPU models disappear and that both direct CPU requests and plan actions fail.
- **Before switching**, drain runs, writes and reservations. Keep the approved web runtime and extension paired. After switching confirm health and digest, authorized roles, model inventory, read-only public monitoring, saved chats, a small media job and the next recovery cycle. Leave resident text models undisturbed.
- **To roll back**, stop new Studio work, settle in-flight jobs, resolve uncertainty and export necessary assets. Disable CPU finishing and restart on the same release first. If you need older binaries, test the previous runtime and matched extension privately with current data. An older reader may lack retention semantics. Preserve newer receipts, files and conversations.

### Diagnostics

| Symptom | Action |
| --- | --- |
| No Studio entry | Check role, team membership, trial scope, CPU switch, registry, build digest and file permissions |
| Remote models missing | Check the private alias, worker directory and approved inventory. Verify host identity and lock ownership before dispatch |
| A remote job is deferred | Wait for a compatible resident engine. Review and retry the failed step. Stay on CPU for independent work |
| Conflict after approval | Refresh the version. Check other tabs, inputs, current project and role before approving again |
| Storage limit reached | Download and verify unused deliveries, then explicitly unpin and delete eligible jobs. Never remove the media directory by hand |
| Stuck or uncertain job | Check the worker and previous receipt before a retry. Preserve evidence and keep the affected workspace read-only until reconciled |
| Hash check fails | Quarantine the affected copy, reinstall the pinned release or recover the prior accepted input. Do not override validation |

The CPU sandbox has an empty environment, a private network namespace, no GPU access, a 384 MiB temporary filesystem, a 512 MiB JavaScript heap, a per-file bound, a CPU limit and an eight-minute watchdog. The heap bound does not cover native codecs, buffers or the parent process. Check service memory and disk headroom before raising concurrency or introducing new codecs.
