# From Studio to an Unreal Engine 5.8 project

Create **Lantern Quay**, a single-player harbor scene with a playable keeper, a prop and an editable camera move. Studio delivers the C++ project, editor plugin and two self-contained models. A licensed workstation builds the game and renders the sequence. Each Windows or Linux target needs its own native evidence.

| Your next step | Guide |
| --- | --- |
| Prepare the source and verify the download | [Start with one revision](#start-with-one-revision) |
| Compile and package on the target machine | [Windows and Linux builds](UNREAL-BUILD.md) |
| Review imported art and render the camera move | [Editor workflow](UNREAL-EDITOR.md) |
| Test interaction, saves and controls | [Gameplay](UNREAL-GAME.md) |

The version 2 build tool checks the approved revision, asset hashes, editor import receipt and tool identities. The project format remains compatible with RC18. A successful export leaves compilation, gameplay, frame timing and film review open.

## Start with one revision

1. Open `/studio` in a private web or VS Code conversation. Choose **Unreal Engine · prop, character and project**. Leave both reviews enabled. Check the prop and keeper separately and approve only the version you see.
2. For your own art, choose **Unreal Engine · project with local files**. Confirm rights. Supply the prop GLB as primary input and a humanoid GLB as character. Add an optional PNG prop material and a motion GLB with humanoid rotation tracks or [numeric SOMA archive](STUDIO-MOTION.md). Local files together must fit within 5 MiB. For larger sources, use eligible authorized results within the worker budget.
3. Open **Conversation revisions** and expand the completed project. Retain the revision if needed. Record the full SHA-256 from the verification control. Download `unreal.zip` and the job manifest separately. Both adjacent GLBs match the corresponding archive entries byte for byte.
4. Verify the original ZIP on the workstation with the matching build tool. Follow the [build guide](UNREAL-BUILD.md) in order. Never authorize compilation from a prompt, an untrusted hash or a downloaded executable.

The brief names the revision. The standard scene, rules and camera use authored templates. Extend them in a separate trusted checkout. Studio fits uploaded geometry to its skeleton. Inspect the result closely if proportions or skin weights differ. A supplied motion file takes precedence over extra rotation clips from a Studio character. Use the original SOMA file for trajectory data.

## Harness and API contract

| Interface | Contract |
| --- | --- |
| Read-only MCP session | `studio_manifest` exposes the `unreal` production descriptor. `studio_file` serves flat starter files only. A model cannot supply directories, code, plugin URLs or engine targets. |
| `generate_asset` | “Create a UE5 project” can select `scene.unreal` with a standard prop or authorized prior GLB. Use Studio for role-specific uploads. The gateway exposes no engine execution route. |
| Studio queue | The server must enable CPU finishing. Studio checks owner, conversation, project, plan version and model revision. Tasks run serially without the engine, model downloads, GPU reservation or provider quota. |
| Ordered output | `unreal.zip`, `asset.glb`, `character.glb`. Only the GLBs can feed later GLB inputs. Keep native builds, packages, receipts and saves on the workstation. |

Submit this example through the authenticated Studio plan endpoint using the active conversation and a fresh request ID. Follow the normal [review and cancellation protocol](STUDIO-OPERATIONS.md#api-for-authorized-clients).

```json
{
  "conversationId": "<current conversation>",
  "requestId": "<fresh request ID>",
  "steps": [
    {"id":"prop","type":"mesh.prepare","modelId":"studio-asset","prompt":"Tide gauge","review":true},
    {"id":"hero","type":"character.animate","modelId":"studio-character","prompt":"Keeper","review":true},
    {"id":"harbor","type":"scene.unreal","modelId":"studio-unreal","prompt":"Lantern Quay",
     "input":{"stageId":"prop"},"auxiliary":{"character":{"stageId":"hero"}}}
  ]
}
```

### Generate a sample without a server

Run from a trusted checkout with Node 24.24.0 or a newer 24.x. The generator and verifier use TypeScript sources without npm installation. A packaged worker also exists at `dist/studio3d.mjs`. Use a canonical private job directory and a fresh output directory. These commands produce and inspect source without running the editor.

```sh
umask 077
JOB=$(mktemp -d)
printf '%s\n' '{"version":1,"task":"unreal","triangleBudget":24000}' > "$JOB/request.json"
node ops/studio3d/main.ts --request "$JOB/request.json" --output "$JOB/export" > "$JOB/receipt.json"
node ops/studio-unreal/main.ts --plan --archive "$JOB/export/unreal.zip" --render
```

Optional keys are `source`, `character`, `material`, `motion`, `height` in metres from 1.4 to 2.1, and `triangleBudget` from 512 to 24,000. File references are local basenames within the job. The worker caps each input at 16 MiB, the combined prepared GLBs at 8 MiB and the project ZIP at 16 MiB. The import operator always regenerates native and build sources and checks exact archive bytes before extraction. It relies on an independent approved digest for provenance. A matching ZIP alone cannot establish that the models are trustworthy.

## Design decisions and ports

The following patterns were reimplemented in YED1Z. No external repository, snippet, service, submodule, runtime dependency or marketplace plugin was imported.

| Reference | Adopted pattern | YED1Z implementation |
| --- | --- | --- |
| [Unreal MCP](https://github.com/chongdashu/unreal-mcp) | Separate an assistant interface from the native editor adapter | Studio discovers a typed production path. A project-local C++ editor module owns import, map and Blueprint creation. |
| [BlueprintAgentBridge](https://github.com/Teolabar03/BlueprintAgentBridge) | Run a bounded headless editor operation with a machine-readable result | The operator asks for one named commandlet, validates receipts and stops on a missing or inconsistent result. There is no persistent bridge. |
| [GenOrca Unreal MCP](https://github.com/GenOrca/unreal-mcp) | Organize capabilities by domain and make the operation catalog discoverable | One production descriptor, fixed inputs, three registered outputs and separate local actions. No arbitrary Python or console tool. |
| [UET](https://github.com/RedpointGames/uet) | Separate engine build, test and distribution stages | The operator plans fixed invocations of Epic tools. Source approval, import, native testing, cooking, package proof, gameplay and rendering have separate evidence. |
| [Epic Interchange](https://dev.epicgames.com/documentation/en-us/unreal-engine/importing-assets-using-interchange-in-unreal-engine?application_version=5.8) and [packaging](https://dev.epicgames.com/documentation/en-us/unreal-engine/packaging-your-project?application_version=5.8) | Use the engine's asset pipeline and platform build tools | Embedded GLBs, Interchange, Blueprint, Sequencer, Movie Render Queue, UnrealBuildTool and AutomationTool. |

## Qualification sequence

| Stage | Implemented path | Exit criterion |
| --- | --- | --- |
| Source and authority | Shared UI, harness, owner-scoped receipt, fixed project templates, bounded inputs | Inspect the ZIP, reject changed files and foreign downloads, reproduce the approved output. |
| Native setup | Local editor module, source targets and game rules | Build both editor modules against the exact UE 5.8 patch. Treat every other branch as unverified. |
| Assembly | Original level, PBR prop, keeper, skeleton and clips, Blueprint child, camera, cut and PNG preset | Validate the receipt and reopen all saved packages. Check art with the real renderer. |
| Game | Character movement, local ability, interaction, quest, save, collision, physics and guide | Run both automation tests, package Development and pass the unattended journey. Test input, save, restart and performance manually. |
| Film | Authored 90-frame shot at 30 fps and 1280 × 720 | Require every frame, inspect motion, lighting, composition and continuity. |
| Production | Private package and rollback rehearsal | Verify service isolation, permissions, capacity, recovery with retained bytes, licensing and operator sign-off. |

The initial automatic contract accepts GLB. FBX, USD, IK Rig and Control Rig are manual editor workflows. Additional rigs, MetaHuman assets, Animation Blueprints, authored Niagara effects, PCG, Landscape, Nanite and Lumen require separate content or renderer work. There is no automatic conversion from a brief into arbitrary game logic, shipping certification or game distribution. See the [editor guide](UNREAL-EDITOR.md#optional-artist-workflows) for safe extension points.

## Regression controls

Run `npm run check`, `node --test tests/unreal*.test.ts` and the real confined-worker suite in the [Studio operator guide](STUDIO-OPERATIONS.md). The portable game test requires a C++20 compiler and is independent of the Unreal SDK. Run `npm run --silent audit:bundles` to inspect actual bundled package inputs, external imports and both lockfiles offline. The build check rejects bundled or directly imported external packages in the Studio 3D worker and Unreal operator. This check covers the local module graph. Native engine plugins, external processes, model provenance and workstation security have separate acceptance criteria.
