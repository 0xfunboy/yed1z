# Studio 3D production guide

Use the Studio production plan for admission, identity, approvals and recovery. This guide covers the CPU stages after a source has been cleared for use. The worker can also create two original examples, a ceramic harbour gauge and its keeper. A prompt alone selects neither geometry nor a character design. Explicitly connect the image and reconstruction stages for new designs.

## Choose a path

For the Unreal Engine 5.8 project, offline editor plugin and native checks see the [Unreal Engine production path](UNREAL-PLAN.md).

| Studio operation | Worker task | Primary input | Optional inputs | Delivery |
| --- | --- | --- | --- | --- |
| Local inspection | `inspect` | `source` GLB | None | Structural report |
| `mesh.prepare` | `asset` | Optional prop GLB as `source` | `material` PNG | `asset.glb` |
| `character.animate` | `character` | Optional humanoid GLB as `source` | `material` PNG, `motion` GLB or SOMA77 NPZ | `character.glb` |
| `scene.game` | `game` | Optional prop GLB as `source` | `character` GLB, `material` PNG for the prop, `motion` for the actor | `game.zip` and both GLBs |

1. Review the image or source mesh. Use the authorized image model and local TripoSR route when starting from a picture. Preserve the editable original, permission record, seed and digests.
2. Run `mesh.prepare` on a prop. Confirm the scale, connected pieces, pivots, UV boundaries, silhouette and materials. A disconnected island can be dust or an intended part. Inspect both before deleting anything in an editor.
3. For a character, supply an upright A-pose with both hands clear of the legs. Work in metres, with positive Y up and positive Z facing forward. Review the generated bind pose in the expanded preview before approving the next step.
4. Send the prop and actor separately to `scene.game`. Include the motion master again if its clip must be baked into the game file. Each run builds the standard skeleton and motion library. The character input supplies geometry. A byte-identical built-in keeper at the requested height retains its authored equipment anchors.
5. Extract `game.zip` into a new directory. Open `index.html` locally to play. Open `project.godot` in Godot 4.5 to edit the scene, collision logic, camera, lighting and inventory. Keep the two GLBs beside the project file. The browser build has embedded copies and needs no server, accounts or remote assets.

The gateway pins the worker, checks access to the source job, stages the inputs and verifies the returned sizes and SHA-256 digests. The CLI accepts local files directly and belongs in an operator-controlled workspace. Keep raw source files, requests and receipts private. Never pass a request-supplied path, executable, user name, project name or access token to the maintenance utilities.

## Controls and deliverables

The gateway parameter `actorHeight` becomes `height` in the CLI request. It accepts 1.4 to 2.1 metres for character and game jobs and defaults to 1.814. `triangleBudget` is an integer from 512 to 300,000 for standalone generation, or 512 to 24,000 for a game. The default is the corresponding maximum. The game cap includes the prop and character together.

The worker writes `report.json` for every task and a second copy of `index.html` beside a game archive. A successful process emits one JSON receipt with the task, request digest, source digests, output list, byte counts and hashes. The main metrics describe the character in a game. `report.prop` carries the prop metrics. `reviewRequired` remains true after automatic checks. The gateway returns the selected media files and metrics, while the independent CLI retains the full report.

### Geometry and materials

- The reader accepts embedded GLB 2.0 triangle primitives, finite transforms, explicit or sequential indices, static meshes and one four-weight skin set per skinned primitive. It flattens node transforms and reverses mirrored winding. It checks bounds, joints, normalized weights, animation channels, image lengths and PNG checksums.
- Cleanup welds matching position, UV and color tuples. It removes zero-area faces, duplicate faces and unused vertices. Props split by welded position connectivity and get a center pivot per part. A hinge or socket requires a deliberate placement. The game defines those independently.
- If the target is lower than the cleaned geometry, the reducer contracts short interior edges in independent groups. It avoids open and non-manifold boundaries, checks shared neighbors and rejects severe normal changes. Per-face atlas corners retain their UVs. Severe reduction can stretch textures. A budget that cannot retain usable parts fails. Keep a full-detail delivery and generate a separate game variant.
- Missing UVs receive a planar projection on the widest two axes. Check overlap before painting. Normals and tangent frames are regenerated. The procedural examples carry color, normal and packed occlusion, roughness and metallic maps. Supplied maps retain the source tint. A material PNG generates a repeating dielectric map set and replaces maps across the selected object. Use opaque 8-bit RGB or RGBA sRGB, 32 to 2,048 pixels per side. The output maps have a maximum dimension of 1,024 pixels. Inspect roughness, normal direction and seams in Blender under moving light.
- The reader rebuilds a restricted representation and drops arbitrary extras. Keep the source if custom bones, authoring history, multiple UV sets, morph targets, original hard normals, shader extensions, special samplers or constraints matter. Bake or convert unsupported data explicitly before using this path.

### Skeleton, motion and review

The standard rig has 21 joints. It includes hips, spine, chest, neck, head and bilateral shoulder, upper arm, lower arm, hand, thigh, shin, foot and toe chains. Skinning assigns up to two normalized influences by distance to bind segments. This assumes human proportions. Check elbows, shoulders, knees, loose clothing, toe clearance and weight transfer manually. Non-humanoids, fingers, faces and a custom deformation rig require dedicated authoring.

The authored library contains `Idle`, `Walk`, `Turn` and `Reach`. Walk uses two-link inverse kinematics, a hip-height curve and alternating planted intervals. A standard-size stride travels 1.08 metres in 0.72 seconds. Player speed scales with height. A chest attachment keeps the pack on the skeleton. The game drives movement and interaction with authored clips. Added clips are available as `Retarget1` and subsequent names for review or selection in the editor.

| Motion source | Contract | Behavior |
| --- | --- | --- |
| GLB | One to 28 linear clips with matching humanoid rotation tracks, up to 3,600 keys per channel and 120 seconds | Transfer local quaternion deltas from the source rest pose. Common Mixamo aliases are recognized. Source translation and scale are ignored. Match joint axes and bind poses first. |
| SOMA77 | One numeric archive matching the [Kimodo adapter master format](https://github.com/ubaada/kimodo-qwen-adapter/blob/main/kimodo_glb.py) | Convert selected global joint matrices to local rotations, align the A-pose arms with the reference T-pose, preserve sign continuity and scale the root trajectory to hip height. Horizontal movement starts at the origin. |

The archive reader accepts only contiguous little-endian float32 `soma_global_rots` shaped `[T,77,3,3]`, `soma_root_pos` shaped `[T,3]`, scalar `soma_hip_y` and scalar `fps`. The optional prompt field is skipped without decompression. No archive member becomes a filesystem path. There is no pickle or Python evaluation. The maximum is 3,600 frames, 120 seconds and 12 MiB of expanded entries. The adapter runs offline on an existing clip. Generating new motion requires separately provisioned and reviewed model and encoder weights.

The expanded web preview shows Studio parts with base colors and pivots. For eligible Studio skins, choose a clip, press Play or scrub the time slider. Playback stops when hidden or closed. The software renderer limits motion to 24,000 vertices and 24,000 triangles, and bounds key counts and pixel work. The embedded texture viewer for sprite and TripoSR outputs remains separate. Use the actual GLB in a material-aware renderer for final approval.

### Playtest

Move with WASD, arrows or the on-screen arrows. Walk to the chest and press E. Check that the right hand reaches, the lid rotates at the rear edge, the pack appears once and a repeated action does not duplicate it. Carry the pack to the gauge and press E to finish. Reopen to check persistence, then use R to reset. Saves use a digest of both models. Browser storage depends on local file permissions and remains session-only where storage is blocked. Godot stores its save in its own user directory.

When running `test.gd` manually, isolate the Godot user profile. The test deliberately resets its own save. Use the private build tool below for a clean import and export.

## Run the standalone worker

Use Node 24 from the approved development environment. The worker uses Node built-ins and project TypeScript modules. Supply the two flags and their values in the order shown. Use an existing canonical input folder, stage ordinary files with a single link, and select an absent output directory. Commands below assume an approved private workspace in `$JOB`.

```sh
umask 077
printf '%s\n' '{"version":1,"task":"game"}' > "$JOB/request.json"
node ops/studio3d/main.ts --request "$JOB/request.json" --output "$JOB/example" > "$JOB/example-receipt.json"
node --test tests/studio3d-*.test.ts tests/inline-preview.test.ts tests/media-ui.test.ts
```

A request using all optional source roles follows. Only basenames are accepted. Place the input files beside the JSON. Supply GLB or NPZ as the motion master according to the source available.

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

The private [build CLI](../ops/studio-blender/main.ts) is separate from the gateway and receives the same `asset`, `character` or `game` request. No Blender file, game archive, script or native program supplied through chat is executed. The utility regenerates trusted sources, verifies the tool hashes, invokes isolated children, checks results and writes a local build receipt.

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

The original example has 3,428 character triangles, 2,224 prop triangles, 21 joints, four authored clips and twelve rigid prop parts. The automated tests cover reconstruction-style input, UV seams, triangle budgets, skin weights, deterministic deliveries, malformed media, file isolation, offline HTML and the embedded game sources.

The private rehearsal exercised Blender 4.5.3 LTS, Godot 4.5.1, the Khronos validator and Chromium at 390 and 1,150 CSS pixels. Three.js 0.180.0 loaded two character sizes through GLTFLoader. AnimationMixer sampled 120 times per clip at each size. In the authored walk, maximum planted ankle drift was below 0.12 mm and vertical deviation below 0.63 mm. These measurements cover the controlled straight-line animation with its nominal player speed. They do not measure foot contact in collisions, gameplay blending or externally generated clips.

The automated suite uses synthetic SOMA77 rotations to exercise the numeric path. A separate [local motion rehearsal](STUDIO-MOTION.md) used the actual Kimodo model on CPU, baked the fifth clip on two sizes and measured the motion of the hands. It does not characterize GPU memory or latency. Artist sign-off, any user-supplied asset review, graphical performance on intended devices and release authorization remain separate decisions.
