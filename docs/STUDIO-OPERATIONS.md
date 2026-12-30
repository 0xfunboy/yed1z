# Studio operator and integration manual

**RC19 · source candidate · 30 December 2026**

This guide describes a self-hosted installation. See the [3D guide](STUDIO-3D.md), [shots guide](STUDIO-SHOTS.md) and [Unreal build guide](UNREAL-BUILD.md). Generate private verification receipts for your own build.

## Start a production

1. Open a private chat on the intended server in the browser or VS Code. Verify the signed-in identity, project and active conversation. When exporting into a workspace, verify the workspace mapping as well. Choose the current text model as usual. Studio uses the media permissions of the same identity.
2. Enter `/studio` in the composer. The command opens the production controls. The list depends on the operators the server can offer. Start with **Game** to test a complete CPU production or **Shot** to check a master. Describe the intended result. The brief is recorded with each job. Procedural stages have explicit geometry and camera controls. A different description alone cannot redesign their example scene.
3. Choose a prior private result in the current chat, or use local files on an eligible single stage. Confirm usage rights. The combined local file limit is 5 MiB before base64 encoding. The HTTP envelope is capped separately. For a larger source, use an approved single-stage operator import or reference an existing result. Never put a disk path, credential or remote URL in a plan.
4. Set a seed to repeat an experiment and enable intermediate review. Check the actual result, open the larger preview and inspect the receipt. Each approval applies to the displayed version. Confirm the next stage only when the current asset is suitable. A failure leaves earlier outputs available. Inspect the error, then retry only the failed stage or create a new branch.
5. Keep important versions in the library. Export the files and manifest before clearing chat history or deleting the project. Verify every hash after copying. Workspace writes use the existing authorized export route. Creating a Studio plan grants no additional write privileges. A file with the same name must be handled through the existing conflict and approval path.

### Recipes and operating assumptions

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

The first eligible authorized model is selected for each recipe. Inspect the identifier before approval. Absence of a compatible model prevents submission. CPU stages run serially in a separate scheduling group. They use no GPU, external provider or network. A background EVO stage can proceed with the expected Gufo profile already available and pressure checks clear. If this requires a model change, the coordinator defers the stage. A retry is explicit. Interactive legacy generation retains its existing foreground activation rules.

For an artist-directed game, first build and keep an asset and a character separately. Supply them as the primary and character inputs to the game stage. The game regenerates the rig from the actor geometry. Supply the original motion again through the operator CLI when a custom take must be present in the game. The built-in play sequence uses the four authored clips. Inspect additional takes in the editor.

## API for authorized clients

Use the existing authenticated gateway client. All identifiers must come from the current authorized session. The examples below are request bodies. Replace only the chat identifier and use a new random request identifier for a new production. Retries after a lost response must send the identical request body and identifier.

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

A separate camera production uses a layered master.

```json
{
  "conversationId": "CURRENT_CHAT",
  "requestId": "ceramic_trial_0001",
  "steps": [
    {"id":"gauge","type":"shot.render","modelId":"studio-shot","prompt":"Tide gauge on a tiled table","seed":1230,"width":512,"height":320,"params":{"frames":96,"camera":"push","foreground":"leaf","master":true}}
  ]
}
```

A prior result can replace a stage reference with `{"jobId":"APPROVED_JOB","index":0}`. Choose the actual receipt index and MIME type. For two film cuts use `cuts` with two references, each with `startFrame` and `frames`, and match their sum to `params.frames`. Assign `shot.vfx` to `studio-vfx`. A depth guide or matte belongs in `auxiliary`. Automatic guides use `params.depth` or `params.mask` set to `"auto"`. Supply a plate for depth and an overlay for segmentation. Choose either a guide file or the corresponding automatic option.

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

For a local motion upload the `POST /api/media` body uses `type:"character.animate"`, `modelId:"studio-character"`, a prompt, the conversation ID, `background:true` and `auxiliary.motion` containing `name` and `base64`. Encode the file as plain base64 without a data URL prefix. Omit the primary input for the original keeper. Optional primary inputs use the `inputs` array. A local upload is an individual job. Plan idempotency does not cover an arbitrary new single-job POST. Read the job list after a lost response.

## State, quotas and recovery

- A plan is bound to the owner, project, conversation and history revision. A model change, removed input, lost role, changed project or invalid digest stops the dependent step. A reviewed asset does not approve any later revision. Create a new request using accepted inputs to branch at the first changed stage.
- A user can have four running plans and 128 listed plans. Approval and retry consume the same running capacity as creation. Each stage allows eight attempts. The coordinator persists the attempt identifier before dispatch. Interrupted production work is reconciled from its own receipt. Ambiguous execution needs investigation. Do not retry an uncertain external action by creating a second plan.
- A successful stage can be reused by its verified job reference. A submitted request identifier with a changed body is rejected. Removing the plan does not release its identifier while receipts survive.
- Reserve up to 64 MiB of output per pending job in addition to inputs. The temporary budget is 1 GiB per owner. The retained library holds up to 128 files and 512 MiB per owner. The aggregate admission budget is 4,608 MiB. Keep another 1 GiB available for scratch work. Materialized inputs and concurrent pending outputs count in admission.
- Temporary results are eligible for cleanup after eight days. Retention protects against routine expiry. Owner deletion, history replacement and project deletion can invalidate retained assets. Project deletion refuses active or uncertain media. Committed removals use a durable cleanup list. A retained result must first become temporary before a job-level delete.
- A successful database refresh alone cannot recover new file bytes. Require a verified capture of the media stream and its matching receipts before claiming durable recovery. For a restore drill, use a disposable namespace without provider credentials. Check SQLite integrity, job ownership, byte count and hash for every retained output. Exercise retrieval through the restored owner, deny a second identity and confirm no automatic replay or imported browser sign-in. Keep the prior verified point on mismatch.

## Private settings and upgrade from RC18

Apply each setting to the process in the first column. Use the existing protected service configuration and verify the host keys independently before changing releases. Keep account identifiers, aliases, hostnames, addresses, credentials and installation paths outside Git and user-generated plans. The example topology now contains only node roles, labels and link types. A private gateway configuration can still provide `nodes[].host` and `links[].address` with the rest of each complete array.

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

1. Verify the private package checksums against a trusted receipt. Match the repository revision, runtime digest, VSIX and rollback rehearsal in the manifest. Stage the entire runtime in a fresh private directory and preserve the previous runtime. Use Linux x86-64, Node 24.24.0 or a newer 24.x release, Bubblewrap, prlimit and private temporary storage. Check user namespace availability as the actual service identity. Do not run worker processes as root.
2. Preserve the existing reviewed `YED1Z_MEDIA_REGISTRY` and inference team configuration. Apply the settings above, including `YED1Z_STUDIO_CPU_USERS` for a trial on a shared gateway. Point `YED1Z_SHOT_BIN` to the absolute canonical directory with the two approved binaries. Add `YED1Z_SHOT_DEPTH_DIR` for the four reviewed vision files. Omit the last variable for manual guides. Omit both shot variables for a geometry-only trial. The application does not fetch models. Keep deployment paths outside Git.
3. Make runtime files regular files owned by root or the service account, with no group or world write access. Keep parent directories trusted. Use the expected runtime digest. A configured asset that fails integrity or ownership checks disables CPU finishing at startup. Inspect the startup log and authorized media inventory. Expect `studio-asset`, `studio-character`, `studio-game` and `studio-unreal`, plus `studio-shot` and `studio-vfx` when film tools are installed.
4. Test with one isolated account and project. Use a second eligible account outside the trial scope to verify CPU models are absent and both direct CPU requests and plan operations are refused. For the trial account verify a staged game with two approvals, a camera master, a cancelled job, a retained artifact and a recovery rehearsal. Compare the web and extension digests, test small and large views, then record artist and operator acceptance. The private Blender, Godot, interchange and Kimodo utilities remain separate from the gateway.
5. For a live rollout wait until active runs, pending writes and inference reservations are clear. Keep the approved web runtime and extension paired. Confirm health and digest, authorized roles, model inventory, read-only public monitoring, saved chat access, a small media job and the next accepted recovery cycle. Never switch a resident text engine to satisfy a deployment test.
6. For rollback, prevent new Studio work, allow in-flight jobs to settle, reconcile uncertainty and export necessary assets. Disable CPU finishing and restart on the same release first. If a binary rollback is needed, use the previously verified runtime and matched extension. Preserve newer receipts and bytes and activate only after a private compatibility check. An older reader may lack retention semantics. Never restore an old database over current conversations as a release shortcut.

### Diagnostics

| Symptom | Action |
| --- | --- |
| No Studio entry | Check role, team membership, trial scope, CPU switch, registry, build digest and file permissions |
| Remote models missing | Check the private alias, worker directory and approved inventory. Verify host identity and lock ownership before dispatch |
| An EVO job is deferred | Wait for a compatible resident engine. Review and retry the failed step. Stay on CPU for independent work |
| Conflict after approval | Refresh the version. Check other tabs, inputs, current project and role before approving again |
| Storage limit reached | Download and verify unused deliveries, then explicitly unpin and delete eligible jobs. Never remove the media directory by hand |
| Stuck or uncertain job | Check the worker and previous receipt before a retry. Preserve evidence and keep the affected workspace read-only until reconciled |
| Hash check fails | Quarantine the affected copy, reinstall the pinned release or recover the prior accepted input. Do not override validation |

The CPU sandbox has an empty environment, a private network namespace, no GPU access, a 384 MiB temporary filesystem, a 512 MiB JavaScript heap, a per-file bound, a CPU limit and an eight-minute watchdog. The heap bound does not cover native codecs, buffers or the parent process. Check service memory and disk headroom before raising concurrency or introducing new codecs.
