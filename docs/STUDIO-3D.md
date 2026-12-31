# Build a prop, a character and a playable scene

A ceramic tide gauge and a harbor keeper are enough to test the full art pipeline. Prepare the two models independently, review them together and export a game you can play in a browser or edit in Godot. For a different art direction, start with your own geometry or reconstruct an approved image before preparing the mesh.

[Choose inputs](#choose-a-path) · [Test the game](#playtest) · [Run locally](#run-the-standalone-worker) · [Create an editable Blender scene](#offline-blender-and-godot-build)

## Choose a path

In the [Studio panel](STUDIO-OPERATIONS.md#start-a-production), a plan handles access, stage order, approvals and recovery. The [standalone worker](../ops/studio3d/index.ts) uses the task names and file roles below. Both paths use CPU processing. Text labels describe the brief. The supplied geometry, materials and movement determine the result.

| Studio operation | Worker task | Primary input | Optional inputs | Delivery |
| --- | --- | --- | --- | --- |
| Local inspection | `inspect` | `source` GLB | None | Structural report |
| `mesh.prepare` | `asset` | Optional prop GLB as `source` | `material` PNG | `asset.glb` |
| `character.animate` | `character` | Optional humanoid GLB as `source` | `material` PNG, `motion` GLB or SOMA77 NPZ | `character.glb` |
| `scene.game` | `game` | Optional prop GLB as `source` | `character` GLB, `material` PNG for the prop, `motion` for the actor | `game.zip` and both GLBs |
| `scene.unreal` | `unreal` | Optional prop GLB as `source` | Same roles as `game` | [Unreal Engine 5.8 source ZIP](UNREAL-PLAN.md) and both GLBs. Native checks follow on a workstation. |

### Review a complete scene

1. **Start with the source.** Keep the editable original, permission record, seed and digests. For a picture, use the authorized image model and [TripoSR reconstruction](../ops/media/TRIPOSR.md). Inspect the back of the mesh where the source image gives no direct information.
2. **Prepare the prop.** Run `mesh.prepare`. Check scale, pivots, UV boundaries, silhouette and materials. Look closely at disconnected islands. A small isolated part may be an intentional detail.
3. **Pose the actor.** Supply the humanoid standing upright, hands clear of legs in an A-pose. Use meters, positive Y up and positive Z forward. Open the expanded preview and approve the bind pose before continuing.
4. **Combine the assets.** Use separate prop and character inputs to `scene.game`. The scene rebuilds the rig and standard clip library from the geometry. A byte-identical sample keeper at the requested height retains its equipment anchors. To bake a custom clip into the game, provide the original motion master again.
5. **Open the result.** Extract `game.zip` into a new directory. Play `index.html` locally with both GLBs embedded. The browser build needs no server, accounts or remote assets. For editing, open `project.godot` in Godot 4.5 with both GLBs beside it. The scene, collision logic, camera, lighting and inventory are editable.

The gateway pins the worker, checks access to the source job, stages files and verifies output lengths and SHA-256 digests. The CLI works directly with files. Run it in a trusted, private workspace. Keep raw sources, requests and receipts there. Never forward a user-supplied path, executable, username, project name or access token to maintenance utilities.

## Controls and deliverables

| Control | Range | Default |
| --- | --- | --- |
| `actorHeight` in the gateway, `height` in the CLI | 1.4–2.1 m for an actor or a scene | 1.814 m |
| `triangleBudget` for a single model | 512–300,000 triangles, integer | 300,000 |
| `triangleBudget` for a scene | 512–24,000 triangles across both models, integer | 24,000 |

Read the JSON receipt on stdout. Its `files` list carries names, byte counts and hashes. The `report` records request and source digests. In a scene the primary metrics describe the character and `report.prop` describes the prop. Keep `report.json` for every task. A game also includes a standalone `index.html` beside its ZIP. The gateway returns selected media and metrics. The CLI keeps the full report. Automatic checks leave `reviewRequired` true.

### Geometry and materials

| Step | Processing | Review before you continue |
| --- | --- | --- |
| Read | Embedded GLB 2.0 triangle primitives, finite transforms, explicit or sequential indices, static meshes and one four-weight skin set per skinned primitive. Checks include bounds, joints, normalized weights, animation channels, image lengths and PNG checksums. | Inspect orientation after flattening transforms and reversing mirrored winding. |
| Clean | Matching position, UV and color tuples weld together. The worker discards zero-area and duplicate faces and unused vertices. Props split by welded position connectivity. | Each part starts with a center pivot. Position hinges and sockets deliberately. The game specifies them separately. |
| Reduce | Below the cleaned triangle count, the worker contracts groups of short interior edges. It protects open and non-manifold boundaries, checks shared neighbors, rejects severe normal changes and retains per-face atlas UVs. | Compare texture stretch against a full-detail copy. An impossible budget fails. Make a separate game variant. |
| Shade | Missing UVs get a planar projection on the widest two axes. The worker recomputes normals and tangents. Examples have color, normal and packed occlusion, roughness and metallic maps. Supplied maps retain tint. | Check overlap before painting. In Blender, move a light to inspect roughness, normal direction and seams. |
| Replace material | An opaque RGB or RGBA 8-bit sRGB PNG, 32–2,048 pixels per side, replaces all maps across the selected object with a repeating dielectric set. Output dimensions stop at 1,024 pixels. | Review the [material previews](STUDIO-SHOTS.md#build-and-inspect-a-material). A scene applies the swatch to the prop. |

Preserve the editable source. The reader rebuilds a restricted representation and drops arbitrary extras. Bake or convert custom bones, multiple UV sets, morph targets, original hard normals, shader extensions, special samplers and constraints explicitly. The exported GLB cannot reconstruct your authoring history.

### Skeleton, motion and review

**Check the fit.** The 21-joint human rig has hips, spine, chest, neck and head, with shoulder, upper arm, lower arm, hand, thigh, shin, foot and toe on each side. Each vertex receives up to two normalized influences based on distance to bind segments. Inspect elbows, shoulders, knees, loose clothing, toe clearance and weight transfer. Fingers, faces, non-humanoids and custom deformation need dedicated authoring.

**Choose a clip.** Start with `Idle`, `Walk`, `Turn` and `Reach`. Walk uses two-link inverse kinematics, a hip-height curve and alternating planted intervals. At standard height, a stride covers 1.08 meters in 0.72 seconds. Player speed scales with height. A chest attachment holds the pack. The game uses authored motion for movement and interaction. Added takes appear as `Retarget1` and subsequent names for inspection or selection in the editor.

| Motion source | Contract | Behavior |
| --- | --- | --- |
| GLB | One to 28 linear clips with matching humanoid rotation tracks, up to 3,600 keys per channel and 120 seconds | Transfer local quaternion deltas from the source rest pose. Common Mixamo aliases are recognized. Source translation and scale are ignored. Match joint axes and bind poses first. |
| SOMA77 | One numeric archive matching the [Kimodo adapter master format](https://github.com/ubaada/kimodo-qwen-adapter/blob/main/kimodo_glb.py) | Convert selected global joint matrices to local rotations, align the A-pose arms with the reference T-pose, preserve sign continuity and scale the root trajectory to hip height. Horizontal movement starts at the origin. |

The archive reader accepts only contiguous little-endian float32 `soma_global_rots` shaped `[T,77,3,3]`, `soma_root_pos` shaped `[T,3]`, scalar `soma_hip_y` and scalar `fps`. The optional prompt field is skipped without decompression. No archive member becomes a filesystem path. There is no pickle or Python evaluation. The maximum is 3,600 frames, 120 seconds and 12 MiB of expanded entries. The adapter runs offline on an existing clip. Generating new motion requires separately provisioned and reviewed model and encoder weights.

The expanded web preview shows Studio parts with base colors and pivots. For eligible Studio skins, choose a clip, press Play or scrub the time slider. Playback stops when hidden or closed. The software renderer limits motion to 24,000 vertices and 24,000 triangles, and bounds key counts and pixel work. The embedded texture viewer for sprite and TripoSR outputs remains separate. Use the actual GLB in a material-aware renderer for final approval.

### Playtest

| Test | Expected behavior |
| --- | --- |
| Approach the chest using WASD, arrows or on-screen arrows. Press E. | The right hand reaches, the lid rotates at the rear edge and one pack appears. |
| Press E again, then carry the pack to the gauge and press E. | Inventory stays at one until delivery. The gauge completes the quest. |
| Reopen the game, then press R. | Progress reloads when storage is available and reset clears it. |

Saves depend on a digest of both models. Local browser permissions can limit storage to the session. Godot uses its user directory. Run `test.gd` with an isolated Godot profile because it deliberately resets the save. The [offline build](#offline-blender-and-godot-build) provides a clean import and export.

## Run the standalone worker

Use Node 24.24.0 or a newer 24.x with the trusted source checkout. This worker uses built-in modules and the project's TypeScript code. From the repository root set `JOB` to an existing, canonical private directory. Use regular single-link inputs and a new output directory. Keep both flags in the order shown.

```sh
umask 077
printf '%s\n' '{"version":1,"task":"game"}' > "$JOB/request.json"
node ops/studio3d/main.ts --request "$JOB/request.json" --output "$JOB/example" > "$JOB/example-receipt.json"
node --test tests/studio3d-*.test.ts tests/inline-preview.test.ts tests/media-ui.test.ts
```

To substitute your own assets, adapt this request and choose a new output directory. Only basenames are accepted. Place the input files beside the JSON. Supply GLB or NPZ as the motion master according to the source available.

```json
{
  "version": 1,
  "task": "game",
  "source": "instrument.glb",
  "character": "keeper.glb",
  "material": "ceramic.png",
  "motion": "reach.npz",
  "height": 1.75,
  "triangleBudget": 16000
}
```

### Limits and failure handling

The request limit is 16 KiB. Each staged asset is capped at 16 MiB. GLB metadata is capped at approximately 1 MiB. The mesh budget is 180,000 vertices, 300,000 triangles, 96 primitives, 512 nodes and six million decoded components. The game requires both final GLBs together to fit in 8 MiB. The output budget is 64 MiB. Textures must be embedded and supported PNGs. External URIs, compressed mesh extensions, sparse accessors and arbitrary scripts are excluded.

If a job fails, keep the input and last accepted output. Inspect a fresh working copy, flatten unsupported features, reduce texture resolution or raise an overly strict triangle target. Retry into a new directory. On abrupt termination, quarantine incomplete output until its receipt and hashes have been checked. Never replace the active delivery with a partial one.

## Offline Blender and Godot build

The optional [build CLI](../ops/studio-blender/main.ts) accepts the same `asset`, `character` or `game` request. It regenerates trusted sources, verifies tool hashes, launches isolated processes and records their results. Chat uploads cannot supply Blender files, game archives, scripts or executables to run.

Use an approved Linux x86-64 maintenance environment with Bubblewrap, prlimit and a trusted Node 24 installation. The local kit must include the complete Blender 4.5.3 LTS installation under `blender/`. For a game include Godot 4.5.1 and its matching `linux_release.x86_64` template. Provision the reviewed FFmpeg and ffprobe binaries and the extracted Khronos `gltf-validator` package, version `2.0.0-dev.3.10`. The [tool manifest](../ops/studio-blender/tools.ts) pins the executables and validator code. Protect the entire kit, including its loaded libraries and Blender scripts. Do not mix versions or relax verification after a mismatch.

```sh
systemd-run --user --pipe --wait --collect --working-directory="$PWD" \
  -p MemoryHigh=925M -p MemoryMax=1650M -p MemorySwapMax=0 -p CPUQuota=125% \
  "$(command -v node)" ops/studio-blender/main.ts \
  --request "$JOB/request.json" --output "$JOB/review" \
  --kit "$KIT" --video "$VIDEO_BIN" --validator "$GLTF_VALIDATOR" \
  --frames 36 --size 512 > "$JOB/build-receipt.json"
```

Choose 12 to 60 frames at 12 fps and a square resolution of 384, 512 or 640 pixels. Allocate at least 1 GiB of free scratch space. Tool processes use a private profile, a separate network namespace, fixed argument lists, CPU rendering and private writable staging. The Blender recipe uses the bundled application API, factory startup and disabled automatic script execution. It packs the images, saves and reopens the document, then renders a camera orbit. A private implementation of the exporter should preserve these checks when upgrading tools.

| File | Acceptance check |
| --- | --- |
| `source/` | Regenerated GLBs, worker report and the complete game package for a game request |
| `lantern.blend` | Packed images, review lights, turntable camera, editable geometry and the character actions where applicable |
| `poster.png` and `turntable.mp4` | First frame and a silent H.264 review film. Probe verifies decoded count, frame rate and dimensions |
| `Lantern.x86_64` | Game only. Headless import, interaction test, native export and ten-frame startup must pass |
| `Godot-notices.txt` | Game only. Keep the license and third-party notices from the approved engine with the executable. Check [Godot distribution guidance](https://docs.godotengine.org/en/stable/about/complying_with_licenses.html) and any asset obligations before release |
| `validation.json` | Tool digests, worker receipt, output digests and complete Khronos validation reports. Warnings and errors stop the build |

## Qualification boundary

Use the example as a reference when checking a new worker. Expect 3,428 character triangles, 2,224 prop triangles, 21 joints, four authored clips and twelve rigid prop parts. The automated tests cover reconstruction-style input, UV seams, triangle budgets, skin weights, deterministic delivery, malformed media, file isolation, offline HTML and the embedded game sources.

The private rehearsal exercised Blender 4.5.3 LTS, Godot 4.5.1, the Khronos validator and Chromium at 390 and 1,150 CSS pixels. Three.js 0.180.0 loaded two character sizes through GLTFLoader. AnimationMixer sampled 120 times per clip at each size. In the authored walk, maximum planted ankle drift was below 0.12 mm and vertical deviation below 0.63 mm. These measurements cover the controlled straight-line animation with its nominal player speed. They do not measure foot contact in collisions, gameplay blending or externally generated clips.

The automated suite uses synthetic SOMA77 rotations to exercise the numeric path. A separate [local motion rehearsal](STUDIO-MOTION.md) used the actual Kimodo model on CPU, baked the fifth clip on two sizes and measured the motion of the hands. It does not characterize GPU memory or latency. Artist sign-off, any user-supplied asset review, graphical performance on intended devices and release authorization remain separate decisions.
