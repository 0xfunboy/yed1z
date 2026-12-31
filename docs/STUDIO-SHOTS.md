# Finish a shot and deliver editable layers

Create a four-second camera move, add a foreground insert and hand off the shot with its plate, matte and depth. The CPU worker produces silent 24 fps footage. An editor can change the cut order in OpenTimelineIO or rebuild a composite from the OpenEXR master.

[First render](#render-a-first-shot) · [Edit timing](#prepare-footage-and-choose-exact-edits) · [Track an insert](#composite-key-and-track) · [Reopen layers](#reopen-the-master) · [Exchange cuts](#exchange-cuts-with-opentimelineio) · [Make a texture](#build-and-inspect-a-material)

Use original material or assets you have permission to process. Keep the approved source unchanged and submit each revision as a new job. Compare the same frames across versions for camera position, surface detail, contact shadows and occlusion.

## Choose a path

| Goal | Entry point | Required resources |
|---|---|---|
| Render a scene, trim, composite or review | Gateway `shot.render` or `shot.vfx`, or `ops/studioshot/main.ts` | Node 24, FFmpeg and ffprobe |
| Generate a depth map or isolate the main subject | `ops/studioshot/depth.ts` with `task` set to `depth` or `mask` | Video tools and the CPU vision kit |
| Build a tileable material | `ops/studioshot/textures.ts` or a geometry job with a `material` PNG | Node 24 |
| Export or import a cut list | `ops/studio-interchange/main.ts` | Node 24, local source files on import |

### Decide where to work

| In the [Studio panel](STUDIO-OPERATIONS.md#api-for-authorized-clients) | In a standalone job |
| --- | --- |
| The gateway authenticates the user, reserves resources, stages files and handles cancellation and delivery. | Isolate the utility in a separate private job directory. The JSON examples on this page use this format. |
| Put effect and numeric controls in `params` and authorized file references in inputs or `auxiliary`. | Pass the controls directly in the request and stage local files beside it. |
| Reference MP4 results from the same chat. Provide the exact total frame count. Use a PNG overlay and PNG or MP4 guides. | Mix stills with video, use video overlays and exchange an edit with another application. |

The CPU worker runs without credentials, provider calls, graphics reservations or downloads. For generated footage, use a previously approved clip as the plate. A prompt alone cannot generate video in a finishing stage.

## Render a first shot

Use Node 24.24.0 or a newer 24.x with the [approved film tools](#installation-and-verification-for-operators). Set `YED1Z_SHOT_BIN` to the absolute directory containing them. In your isolated worker, mount an empty private input folder at `/input` and a separate writable parent at `/output`. Save this as `/input/request.json`. Leave `take01` absent.

```json
{
  "version": 1,
  "task": "shot",
  "width": 512,
  "height": 320,
  "frames": 96,
  "camera": "push",
  "foreground": "leaf",
  "master": true,
  "maxBytes": 67108864
}
```

Run from the repository root with the documented paths mounted in the worker.

```sh
node ops/studioshot/main.ts --request /input/request.json --output /output/take01
```

The camera moves toward a glazed ceramic vessel on a tiled surface. Look for an asymmetric handle, water line, painted scale, distant horizon and passing leaf. The pinhole camera samples the geometry four times per pixel. The handle and shadows are approximate. The scene supplies its own relative depth pass.

| Output | How to review it |
| --- | --- |
| `contact.png` | Compare the first, middle and last frames. Check the opening in the handle and the markings. |
| `preview.mp4` | Watch at normal speed and scrub across the leaf. The shot holds at both ends, so some decoded frames intentionally repeat. |
| `master.zip` | Keep the original ZIP and open a copy using the [layer guide](#reopen-the-master). |
| `edit.json` | Read the recipe and frame records in the master. The CLI writes a separate copy. |
| JSON line on stdout | Save the CLI receipt beside the project. Compare file sizes and SHA-256 digests before handoff. |

The gateway returns the MP4, contact sheet and optional master. To compare a clean plate, set `foreground` to `none`. To compare a static camera or sideways move, rerender with `locked` or `pan` in a new output directory.

## Prepare footage and choose exact edits

### Check the plate

- Prepare a square-pixel SDR copy with Rec.709 primaries and no rotation metadata. Keep audio separate. Use PNG, JPEG or a silent, single-stream MP4. H.264, HEVC, VP9 and AV1 depend on decoder availability.
- For MP4, both frame rates must be 24/1. Start at timestamp zero and supply contiguous presentation times and an exact frame count. Normalize variable frame rates and unsupported transfers before import.
- Count frames from zero. A cut includes `startFrame` and ends just before `startFrame + frames`. A still holds for the requested duration. For exactly four seconds from a 97-frame clip, use frames 0 through 95. Retain the spare frame in the source.

### Assemble a 36-frame edit

The CLI takes one source or up to eight sequential cuts. This example starts at frame 12, holds a still for eight frames and returns to the original clip at frame 44.

```json
{
  "version": 1,
  "task": "shot",
  "width": 512,
  "height": 320,
  "camera": "locked",
  "foreground": "none",
  "cuts": [
    {"source": "take.mp4", "startFrame": 12, "frames": 12},
    {"source": "approved.png", "frames": 8},
    {"source": "take.mp4", "startFrame": 44, "frames": 16}
  ],
  "master": false
}
```

The CLI adds 12 + 8 + 16 to derive 36 frames. If you set `frames`, it must equal that sum. Camera and effect time continue across edits.

The decoder preserves aspect ratio, fits the source inside the canvas and pads with black. A push or pan on footage crops in two dimensions with bilinear resampling. Use a rendered camera for true parallax. Primary alpha flattens over black. Supply a separate overlay to preserve editable transparency.

| Control | Contract |
|---|---|
| `version`, `task` | `1` and `shot` or `vfx`. Both share the same compositor |
| `width`, `height` | Multiples of 16. Width 256–1280 and height 256–720. Defaults 512 × 320 |
| `frames` | 24–240 at 24 fps. Default 96 for a single source |
| `source`, `startFrame` | Staged basename and optional frame offset 0–3599. Only video accepts a nonzero offset |
| `cuts` | One to eight sources, each with a positive frame count. Omit top-level `source` and use a zero or absent top-level offset |
| `camera` | `locked`, `push` or `pan`. Defaults to locked with footage and push on the original scene |
| `foreground`, `overlay` | `leaf` or `none`. A supplied overlay replaces the leaf and defaults to `none` |
| `master` | Boolean. Default true in the CLI and opt-in through the gateway |
| `maxBytes` | Aggregate CLI delivery limit from 1,024 bytes to 512 MiB. Default 512 MiB. The gateway fixes the limit at 64 MiB |

A staged basename starts with an ASCII letter or digit. The remaining stem allows letters, digits, dot, underscore and hyphen, up to 90 stem characters. Double dots, paths and URLs are refused. Supported extensions are `.png`, `.jpg`, `.jpeg` and `.mp4`. Files must be regular, have one link and remain stable during the read. The CLI caps a request at 16 KiB, a file at 64 MiB and all source files at 192 MiB. Image dimensions must each be 16–4096 pixels. Each video has up to 3,600 frames and at most one billion source pixels across the entire clip. Gateway upload and quota rules can further constrain these bounds.

## Composite, key and track

Prepare auxiliary layers at exactly the output size. A still repeats. A video layer covers the entire delivery and begins on frame zero, including any interval during which the effect is invisible. Manual mattes and depth maps use delivery coordinates. If you reframe the plate, update the manual guides. The CPU depth estimator follows the camera automatically.

```json
{
  "version": 1,
  "task": "vfx",
  "source": "plate.mp4",
  "startFrame": 12,
  "frames": 48,
  "width": 512,
  "height": 320,
  "camera": "locked",
  "overlay": "insert.png",
  "key": {"rgb": "#00ff00", "tolerance": 0.16, "softness": 0.12},
  "track": {"x": 152, "y": 123, "radius": 8},
  "mask": "holdout.png",
  "depth": "auto",
  "foregroundDepth": 0.62,
  "opacity": 0.9,
  "effectStart": 8,
  "effectEnd": 42,
  "master": true
}
```

### Tune the insert

1. **Track translation.** Select a textured point at least eight pixels from every edge on the first selected frame of a locked video. The tracker compares a fixed 17 × 17 patch by mean-adjusted luminance. The search radius is 1–16 pixels per axis per frame, default 8. The overlay and its matte move together. Low contrast, ambiguity or a lost feature stops tracking. Split at occlusions. Pretrack rotation or perspective changes separately.
2. **Key the background.** Choose the RGB key using normalized Euclidean distance. The smooth transition needs positive softness and `tolerance + softness ≤ 1`. Inspect spill on the original colors. Use a corrected matte for hair, reflections and blur.
3. **Set visibility.** The mask multiplies overlay alpha by encoded matte luminance and alpha. White reveals the effect. Use `mask: "auto"` to estimate the overlay subject before tracking.
4. **Place the effect in depth.** White is near and black is far. The plate hides the effect wherever depth exceeds `foregroundDepth`, default 0.72. Set `depth: "auto"` to estimate relative depth per external source or cut. The built-in scene uses analytic depth. Depth threshold and `opacity` accept 0–1. Opacity defaults to 1.
5. **Check the first and last visible frames.** `effectStart` is inclusive and `effectEnd` exclusive. This example is visible from 8 through 41. The default interval spans the entire output. Outside the interval effect alpha is zero.

For a clean plate, omit effect controls and the overlay and set `foreground: "none"`.

### Local model passes

Set `YED1Z_SHOT_DEPTH_DIR` to the reviewed Linux x64 CPU kit. No dynamic library path override is needed. A single worker may request both automatic depth and automatic segmentation. The sessions run sequentially with two CPU threads. A still needs one inference per cut. A video needs one per selected frame. Model names, revisions, file digests, tensor sizes, ranges and per-inference elapsed milliseconds appear in the report.

| Pass | Model and preparation | Review limits |
|---|---|---|
| Relative depth | [Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/4472b7362082ad9968fee890ca0f1e5aca36b93d), quantized ONNX. The long edge is 518 and the shorter edge rounds to a multiple of 14. A single normalization range spans each cut | Near and far are relative. Monocular inference has no physical scale. Watch for edge drift and temporal shimmer |
| Subject matte | [U²-Net P](https://github.com/xuebinqin/U-2-Net), [rembg ONNX export](https://github.com/danielgatis/rembg/blob/main/rembg/sessions/u2netp.py). A 320 × 320 image uses peak and ImageNet normalization. A smooth threshold spans probabilities 0.2–0.8 | A salient subject can include background detail or miss thin edges. The estimator has no object identity lock or temporal propagation |

To inspect a pass before compositing, place either request in its own file.

```json
{"version":1,"task":"depth","source":"take.mp4","startFrame":36,"frames":24,"width":512,"height":320}
```

```json
{"version":1,"task":"mask","source":"approved.png","width":512,"height":320}
```

```sh
node ops/studioshot/depth.ts --request /input/depth.json --output /output/guide
node ops/studioshot/depth.ts --request /input/mask.json --output /output/subject
```

A still produces `depth.png` or `mask.png`. The latter also produces a straight-alpha `subject.png`. Video produces `depth.mp4` or `mask.mp4` and a decoded contact sheet. Every run includes `map.json`. The movie is an 8-bit compressed guide. Use the automatic in-memory pass or an artist-approved guide to avoid another compression step. Check the isolated subject over light and dark backgrounds, especially inside holes and at boundaries.

## Reopen the master

1. Extract a copy into a new private directory. Import `frames/F0000.exr` onward as one numbered 24 fps sequence. Files use single-part [OpenEXR scanline ZIP compression](https://openexr.com/en/latest/OpenEXRFileLayout.html) with HALF samples.
2. Work in linear RGB with Rec.709 primaries. Tagged BT.709 and sRGB inputs use their respective inverse transfers. Unspecified transfer defaults to sRGB. Decoding and reframing use 8-bit source samples. HALF preserves working layers but cannot recover clipping.
3. Compare a reconstruction using the channels below with the delivered combined RGB.

| Channels | Interpretation |
|---|---|
| `R`, `G`, `B` | Finished linear RGB |
| `plate.R`, `plate.G`, `plate.B` | Clean reframed plate |
| `effect.R`, `effect.G`, `effect.B`, `effect.A` | Premultiplied effect with timing, key, mask, opacity and occlusion applied |
| `depth.near` | Relative near value over the plate, 0 far to 1 near |

Recompose with `effect.rgb + (1 - effect.A) * plate.rgb`. Follow the [OpenEXR alpha convention](https://openexr.com/en/latest/TechnicalIntroduction.html). Avoid applying alpha twice. To change the original key, recover an occluded region, alter physical depth or retrack a layer, return to the immutable inputs. The master stores the effective matte. Keep each original layer separately.

`edit.json` records a directly reusable `recipe` object, source digests, tool versions, normalized camera values and the timeline. Each frame records its cut index, source frame, effect coverage in pixels, optional tracking coordinates, and hashes for the pre-encode RGB, decoded RGBA and available EXR data. Extract the recipe into a fresh request file next to the corresponding staged basenames for a rerender. Changing camera or cut timing can invalidate external guides and tracks. Inference timing records can change even when rendered pixels match.

## Exchange cuts with OpenTimelineIO

Use the separate TypeScript utility on a finished `edit.json` with two to eight cuts. The [OpenTimelineIO data model](https://opentimelineio.readthedocs.io/en/latest/tutorials/otio-serialized-schema.html) carries the edit and relative basenames. Images and videos stay in the private job directory. Keep these originals alongside the returned request. The utility never resolves a network address. For the commands below save the three-cut example as `assembly.json`, with `take.mp4` and `approved.png` in the same folder.

```sh
node ops/studioshot/main.ts --request /input/assembly.json --output /output/assembly
node ops/studio-interchange/main.ts --export /output/assembly/edit.json --output /editor/cut.otio
node ops/studio-interchange/main.ts --import /editor/revised.otio --output /input/revised.json
node ops/studioshot/main.ts --request /input/revised.json --output /output/take02
```

1. Export a single enabled video track. Clips contain local external references with source digests and 24 fps integer timing. The original recipe and input list live in `metadata.yed1z`.
2. In an OTIO-aware editor, reorder or trim the clips. Preserve the Studio metadata, active media reference, basenames and available ranges. The [source range](https://opentimelineio.readthedocs.io/en/latest/tutorials/time-ranges.html) uses a start and duration. A still has a virtual 240-frame hold range starting at zero.
3. Import to a new request path beside all original inputs. The importer validates their digests, rebuilds delivery timing and adjusts an effect spanning the old end to the new end. Any video effect must still match the revised duration. A rerender verifies actual media properties.
4. Check the revised cut frame by frame. The interchange describes the editorial order. The worker applies camera moves, keys and effects during the rerender.

This profile accepts a Studio round trip only. Extra tracks, gaps, transitions, effects in the editorial track, markers, alternate references, changed basenames, fractional times and rates other than 24 fps are refused. Protect the original timeline and its receipt. Digests detect accidental source changes and do not authenticate an untrusted editor.

## Build and inspect a material

Use an evenly lit, straight-on texture sample without strong baked lighting. Supply a non-interlaced opaque RGB or RGBA 8-bit sRGB PNG, 32–2048 pixels per side, up to 24 MiB. Flatten transparency and convert unsupported profiles before import. The output preserves approximate aspect ratio with a maximum long edge of 1024 pixels. Set the physical width of the **output tile** in centimetres if known. Without this input the physical scale remains unspecified.

```json
{"version":1,"task":"material","source":"tile.png","widthCm":30}
```

```sh
node ops/studioshot/textures.ts --request /input/material.json --output /output/tile
```

| File | Use |
|---|---|
| `albedo.png` | Base colour in sRGB. Opposite fringes are blended in linear light to match borders |
| `normal.png` | Tangent-space normal, positive Y, sample as linear data |
| `heightMap.png` | Relative height, bright high |
| `ao.png`, `roughness.png` | Individual occlusion and roughness estimates |
| `orm.png` | Linear data with occlusion in red, roughness in green and zero metallic in blue |
| `repeat.png`, `preview.png` | Three-by-three repeat and two approximate lighting directions on a plane and sphere |
| `material.json` | Dimensions, scale, semantics, source hash and map digests |

The preset estimates dielectric relief and roughness from luminance gradients and wrapped neighbourhoods. It cannot infer material physics, remove baked shadows or calibrate real displacement. Compare both lighting directions, check every repeated edge and replace estimated maps where necessary. A metal surface needs artist-authored metalness. For a geometry job provide the **original tile** as `material`. The geometry worker shares the same map generator and embeds the three [glTF material textures](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#materials).

## Validation and recovery

| Check | Acceptance |
| --- | --- |
| H.264 preview | 4:2:0 limited range, BT.709 matrix and primaries, sRGB transfer. ffprobe scans timestamps independently. The worker decodes every frame and compares RGB on a 24 × 24 grid with 16 samples per cell. It rejects a frame above 14 mean absolute levels on the 8-bit scale. |
| Contact sheet | Eight decoded frames provide a visual check. Zoom into fine details the grid may miss. |
| Layered master | FFmpeg independently decodes the first, middle and last EXR images. Every combined RGB sample must match the linear reference within 0.00025. |

The worker refuses existing output paths and publishes only after verification and a byte-budget check. Handled failures and cancellation clear staging. After a forced kill, let the gateway discard the isolated job directory. For a standalone job, confirm the worker has exited and remove only that abandoned staging directory. Keep partial results out of approved inputs.

| Failure | Corrective action |
|---|---|
| Invalid timing or stream count | Export an independent silent, zero-based 24 fps working copy |
| Layer dimensions or length mismatch | Prepare the auxiliary at delivery dimensions for every output frame |
| Model kit missing or hash mismatch | Restore the reviewed files from the trusted installation, or supply manual guides |
| Tracking fails | Pick a textured point on a locked source, reduce motion per frame or split at the loss |
| Master exceeds the byte limit | Reduce the dimensions or duration, or request a preview and reserve a larger standalone job |
| No change at the effect interval | Inspect key colour, matte polarity, depth threshold and per-frame coverage |

## Installation and verification for operators

Use the project's supported Node 24 version. In an authorized gateway installation, configure `YED1Z_MEDIA_REGISTRY`, `YED1Z_STUDIO_CPU=1` and `YED1Z_SHOT_BIN`. Add `YED1Z_SHOT_DEPTH_DIR` only when the complete vision kit is present. A failed asset or permission check disables Studio at startup. The gateway builds `dist/studioshot.mjs` from the TypeScript entry point. The separate interchange, map extraction and texture utilities run from the source checkout. Keep native binaries, weights, notices and test results outside Git. Bind only the reviewed files read-only, with an empty environment except for the configured worker paths and standard process settings. Use a private writable output parent, no network and no device access beyond a minimal sandbox. The gateway performs binary checks before dispatch. Direct CLI users must verify the tool directory before execution. FFmpeg reads staged inputs over [open file descriptors](https://ffmpeg.org/ffmpeg-protocols.html#fd).

The local verification used the [BtbN Linux x64 GPL build](https://github.com/BtbN/FFmpeg-Builds/releases/tag/autobuild-2026-12-29-12-42) named `ffmpeg-n8.1.4-54-gc9f829d653-linux64-gpl-8.1.tar.xz`. The archive SHA-256 was `5a1efce477419c7c88a598ddc28195c0499e16410c92ca777bb80ef6db2df769`. Preserve the supplied GPL text and review [FFmpeg licensing and codec requirements](https://ffmpeg.org/legal.html) before any distribution.

The optional vision kit uses [ONNX Runtime 1.31.1](https://registry.npmjs.org/onnxruntime-node/-/onnxruntime-node-1.31.1.tgz). Verify npm integrity `sha512-ijnSghbDHVWaQ2nDPmVccPlCHI8kH1Mx1aJ4a/qzRP16bBcVs4E3EqZQKZCkhWnbqN1tuQWxagimFtDpbPYYQw==` and extract only the two runtime files listed below from `package/bin/napi-v6/linux/x64/`. Store them alongside the two reviewed ONNX files. No install script is needed. Keep [the MIT notice](https://github.com/microsoft/onnxruntime/blob/v1.31.1/LICENSE) and [third-party notices](https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt). The selected [Depth Anything Small checkpoint](https://github.com/DepthAnything/Depth-Anything-V2) and [U²-Net P weights](https://github.com/xuebinqin/U-2-Net/issues/208) identify Apache 2.0 terms. Review other variants separately and retain the [rembg attribution](https://github.com/danielgatis/rembg).

| Directory | File | SHA-256 |
|---|---|---|
| `YED1Z_SHOT_BIN` | `ffmpeg` | `435742141dfce2c60b59f902b0779c7d857659f12bd83d2ef07cb7cc6f85e774` |
| `YED1Z_SHOT_BIN` | `ffprobe` | `a1186a6f8d9d36a20c9108b35c71aa59b0858eb7d7b425f3359fa3879c67f631` |
| `YED1Z_SHOT_DEPTH_DIR` | `libonnxruntime.so.1` | `f19a4da48c4c65e0cdccff82354482f657fa91a3455b66174195b94ca55b0e6f` |
| `YED1Z_SHOT_DEPTH_DIR` | `onnxruntime_binding.node` | `e3a108803b8bd33c8e9691b52921c37bede7a6886251aa41219f053d268ee231` |
| `YED1Z_SHOT_DEPTH_DIR` | [model_quantized.onnx](https://huggingface.co/onnx-community/depth-anything-v2-small/blob/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx) | `fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d` |
| `YED1Z_SHOT_DEPTH_DIR` | [u2netp.onnx](https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx) | `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8` |

Run with both environment variables set in isolation. Without local binaries the integration tests report explicit skips.

```sh
node --test --test-concurrency=1 tests/studioshot-*.test.ts
```

### Local qualification on 30 December 2026

Ten tests passed with both kits available. They exercise invalid paths, control ranges, repeatable scene sampling, linear compositing, keying, translation tracking, matching material edges, decoded EXR channels, exact cut pixels, cancellation, byte budgets and model verification. The following measurements used a Linux x64 development worker restricted to three logical CPUs and low priority. These are isolated job measurements. Queue latency, power, GPU throughput and production load were outside this test.

| Exercise | Measured result |
|---|---|
| Bundled original scene, 512 × 320, 96 frames, full layered master | 8.94, 8.97 and 8.93 s wall time over three fresh process runs. Identical MP4, contact, sidecar and ZIP digests. ZIP 33,162,439 bytes. 96 decoded frames. Worst sampled mean error 1.457 |
| Depth on 24 selected video frames | Median 150.2 ms per inference |
| Segmentation on 24 selected video frames | Median 98.95 ms per inference |
| Simultaneous controls, two stills, automatic depth and mask, 24 delivery frames | 1.02 s total. Two models ran sequentially |
| Instrumented repeat, peak resident size from GNU time inside the sandbox | 166,220 KiB for the scene, 453,512 KiB for video depth and 476,360 KiB for the combined still job. These are process peaks, excluding aggregate sandbox memory |

A separate editorial verification used the [official OpenTimelineIO 0.18.1 library](https://pypi.org/project/OpenTimelineIO/0.18.1/) in an isolated external validator. It read and rewrote a 36-frame assembly with a 12-frame video cut, an eight-frame hold and a 16-frame video cut. Import and rerender produced the same MP4 SHA-256 `b1f053c387c1c848921842af768b996332c4e84cf3069fcb8a90e488430036b4` and the same sidecar. The validator then moved the final clip first and trimmed it to 12 frames at source offset 55. The revised render decoded exactly 32 frames. Seven rejection cases covered traversal, remote references, timing, rate, digest, added effects and an additional track. No editorial library is required at runtime.
