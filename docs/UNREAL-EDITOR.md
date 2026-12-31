# Import the Harbor scene and direct its camera

Start with the verified Studio export and finish with an editable map, a playable keeper and a three-second camera sequence. This workflow targets Unreal Engine 5.8 on a licensed workstation.

[Import](#import-a-clean-revision) · [Check the assets](#inputs-and-proof) · [Review the camera](#review-and-render) · [Develop the art](#optional-artist-workflows)

The project-local C++ plugin lives under `Plugins/Yed1zStudio`. It uses Epic's Interchange, Interchange Assets and Movie Render Queue plugins. Its entry points are two Tools menu commands and the `Yed1zImport` commandlet. It has no network client, listener, script interpreter or general file picker.

## Import a clean revision

Use the [build guide](UNREAL-BUILD.md) to verify the authenticated archive digest, regenerate and extract the source in a fresh private directory and build `Yed1zHarborEditor` for Development. Use an account with no unrelated projects or credentials mounted. Run only one process per working copy. A generated ZIP contains native source that needs review.

**Choose one import path.** Prefer the build tool’s import step for repeatable evidence.

- **Interactive.** Open a fresh compiled project with `/Engine/Maps/Entry` as the startup level. Save work, stop Play, choose **Tools → YED1Z Studio → Import Harbor** and confirm. The editor creates a new level. The configured Harbor startup map exists only after a successful import.
- **Command line.** On an isolated Linux workstation with the verified project already compiled, supply absolute paths for both variables below. Keep the process log and require a zero exit.

```sh
"$UE_ROOT/Engine/Binaries/Linux/UnrealEditor" "$PROJECT/Yed1zHarbor.uproject" \
  -run=Yed1zImport -unattended -nop4 -nosplash -NoSound -nullrhi -stdout
```

**If import succeeds**, require `Saved/Yed1z/Import.json` and verify the corresponding packages. Open `/Game/Yed1z/Maps/Harbor` and start Play In Editor. The stored level includes a Player Start and camera. The game mode creates the dock, props, keeper and lighting on play. Follow the [gameplay checks](UNREAL-GAME.md#controls), then stop Play and choose **Tools → YED1Z Studio → Open Harbor Sequence**.

**If import stops**, inspect `LogYed1zImport` and the Interchange or shader diagnostics. Both paths use the same fixed importer. It rejects busy Interchange, nonempty `Content/Yed1z`, conflicting packages and previous receipts including `.partial`. Preserve logs and the working copy. Packages may already exist. Resolve the cause and start a fresh copy to protect artist edits.

## Inputs and proof

| Source or package | Required result |
| --- | --- |
| `SourceArt/asset.glb` | One combined static prop under `/Game/Yed1z/Generated/Prop` with part transforms baked |
| `SourceArt/character.glb` | One skeletal mesh under `/Game/Yed1z/Generated/Character` with the keeper skeleton, at least 21 bones, hips, head, both hands and both feet |
| `/Game/Yed1z/Generated/M_Harbor` | Two-sided vertex color material for procedural surfaces |
| `/Game/Yed1z/Blueprints/BP_Harbor` | Compiled editable child of `AYed1zHarborMode`, selected as the level's default game mode |
| `/Game/Yed1z/Sequences/Harbor` | One camera binding, one cut, nine keyed transform channels and 90 frames at 30 fps |
| `/Game/Yed1z/Sequences/Output` | Movie Render Queue primary configuration with deferred shading and 1280 × 720 PNG output |

Use only the two generated GLBs, at most 8 MiB and 24,000 triangles combined. The source verifier checks the geometry budget and Studio skeleton. The editor rechecks the GLB 2.0 envelope, origin tag, embedded resources and metallic-roughness materials. URIs and extensions are rejected. Embedded images must be PNG. Each import must produce materials, bound material slots and textures when images are present. Review albedo, UV seams, normal orientation, roughness and metallic response under the game lights. Counts cannot establish shading quality.

All animation clips must survive on the same skeleton, with positive finite duration and unique matching name suffixes. The expected order is Idle, Walk, Turn, Reach and any Retarget1 through RetargetN. If the installed translator drops or renames a clip, the import fails. Check the translator build, skeleton mapping and source revision. Scrub every clip and inspect floor contact, hands, shoulder twist, root motion and loop seams.

The UTF-8 receipt contains `version` 1, `success`, `engine`, `map`, `sequence`, `moviePreset`, `blueprint`, `staticMeshes`, `skeletalMeshes`, `materials`, `textures`, `bones`, `animations`, `cameraCuts`, `fps`, `frames`, `packages` and `enabledPlugins`. The map is checked separately from the asset package list. The editor reads both sources again before writing `assetSha1` and `characterSha1` as freshness checks. Trust comes from prior SHA-256 verification against the authorized revision. The plugin flags record enablement only. Keep the receipt with the operator's build, automation, package and playtest evidence.

## Review and render

Duplicate the sequence and preset before editing. Keep the original bindings for verification.

| Camera setting | Authored value |
| --- | --- |
| First key, frame 0 | (−810, −740, 545) cm |
| Last key, frame 89 | (−708, −656, 498) cm |
| Look target | (−100, 100, 75) cm |
| Field of view | 53° |
| Timing | 24,000 ticks per second. Frame 90 is the exclusive end. |

For a verified Linux render, use `--render` with a Vulkan-capable GPU. For manual review add the Harbor sequence and map to Movie Render Queue, select the Output preset and render into an empty `Saved/Yed1z/Frames` directory. Expect `Harbor_0000.png` through `Harbor_0089.png` and no sound.

Inspect the first, middle and last frames, then watch the entire move for framing, missing textures, shader artifacts, lighting and motion continuity. Keep this evidence separate from headless playtest results. A null renderer cannot validate image quality.

## Optional artist workflows

Use a separate working copy for these changes. The fixed commandlet only consumes the Studio GLBs.

- **FBX**. Use Content Browser Import under a separate artist folder for a trusted model or animation. Check centimeters and axes. For an animation-only import choose the keeper skeleton only if the hierarchy matches. Otherwise import a separate skeleton, then retarget. Review the [FBX animation pipeline](https://dev.epicgames.com/documentation/unreal-engine/fbx-animation-pipeline-in-unreal-engine?application_version=5.8).
- **USD**. Enable [USD Importer](https://dev.epicgames.com/documentation/unreal-engine/API/PluginIndex/USDImporter?application_version=5.8) in a supported editor installation, restart and inspect a trusted, locally resolved stage. Review layer dependencies, units, up axis and time codes before importing selected assets into a separate folder. Keep the source stage for round trips.
- **IK Rig and Control Rig**. Enable the corresponding editor plugins. Create IK Rig assets for the source and keeper, define the retarget root at the hips and map arm, spine and leg chains in an IK Retargeter. Align the rest poses and preview contacts before exporting copies of the clips. Create a Control Rig for the target skeleton, bind a skeletal actor in a duplicate sequence, bake to controls if the rig has a backward solve and correct feet and hands. Bake reviewed animation to a new asset. The generated camera sequence contains no character control track. See Epic's [retargeting guide](https://dev.epicgames.com/documentation/unreal-engine/ik-rig-animation-retargeting-in-unreal-engine).

## Design and test references

The templates use Epic's [synchronous import API](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/InterchangeEngine/UInterchangeManager/ImportAsset?application_version=5.8), [Blueprint creation](https://dev.epicgames.com/documentation/unreal-engine/API/Editor/UnrealEd/FKismetEditorUtilities/CreateBlueprint?application_version=5.8), [camera cut track](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/MovieSceneTracks/UMovieSceneCameraCutTrack?application_version=5.8) and [command-line rendering](https://dev.epicgames.com/documentation/en-us/unreal-engine/using-command-line-rendering-with-move-render-queue-in-unreal-engine?application_version=5.8). Evaluated alternatives included [glTFRuntime](https://github.com/rdeioris/glTFRuntime-docs), [Sketchfab's editor integration](https://github.com/sketchfab/unreal-plugin) and [Epic's publishing hook](https://github.com/EpicGames/tk-unreal/blob/master/hooks/tk-multi-publish2/basic/publish_movie.py). Harbor keeps asset generation local and editor-only. No third-party plugin is bundled.

Run `node --test tests/unreal-editor.test.ts` with the repository's Node version to check source generation, real Studio GLB fixtures and operator path consistency. These checks cover source contracts. Native compilation, Interchange behavior, saved package reload, material appearance, animation playback and rendered output require the target engine and workstation.
