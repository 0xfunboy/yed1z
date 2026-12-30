# Unreal Engine production path

**RC19 • source candidate • 30 December 2026**

The v2 [build operator](UNREAL-BUILD.md) rechecks the approved revision, asset hashes, editor import receipt and tool identities. The project format remains compatible with RC18. A successful source check leaves native compilation, gameplay, frame timing and film review pending on the licensed workstation.

Studio can prepare an original Unreal Engine 5.8 project, two self-contained models and an editor import workflow. The native project targets Windows and Linux. Each machine must prove its own build, game and render results. An exported project has no native qualification until those receipts exist.

Read the [game guide](UNREAL-GAME.md), [editor guide](UNREAL-EDITOR.md), [Windows and Linux build guide](UNREAL-BUILD.md) and [Studio operating limits](STUDIO-OPERATIONS.md). Check the release record before attempting a deployment.

## Start with one revision

In a personal conversation, open `/studio` in the web client or VS Code. Select **Unreal Engine · prop, character and project** and keep both review steps enabled. Inspect the prop and the keeper independently. Approve only the current revision. For custom inputs select **Unreal Engine · project with local files**. Confirm rights for your files. The primary GLB is the prop. The additional inputs are the humanoid GLB, optional PNG material for the prop and a motion file. A supported motion file is a GLB with humanoid rotation tracks or a [numeric SOMA archive](STUDIO-MOTION.md). All local files together must fit within 5 MiB. Use a prior authorized result for a larger asset within the worker budget.

Open **Conversation revisions** and expand the completed project. Keep the revision if needed. Record the full SHA-256 from the verification control. Download `unreal.zip` and the job manifest separately. The two adjacent GLBs are byte-identical to their archive entries. On the workstation verify the original ZIP and stage it with the matching operator. Proceed through the build guide in order. Never authorize compilation from a prompt, an untrusted hash or a downloaded executable.

The brief labels a revision. The standard scene, rules and camera are authored templates. Extend them in a separate trusted checkout. Uploaded geometry is reprocessed against the Studio skeleton. For a character with different proportions or authored skin weights, inspect the fit before use. A separate motion input takes precedence over extra rotation clips from a Studio character. Use the original SOMA input for trajectory data.

## Harness and API contract

- `studio_manifest` exposes the separate `unreal` production descriptor over the read-only MCP session. `studio_file` remains limited to flat starter files. No directory, code, plugin URL or engine target is accepted from a model.
- A direct request such as “Create a UE5 project” can select `scene.unreal` through `generate_asset`. A standard prop or an authorized prior GLB is supported there. Use Studio for role-specific uploads. A build request requires independent evidence. The gateway has no Unreal execution endpoint.
- The owner, conversation, project, plan version and model revision are checked through Studio. The existing finishing queue serializes this work on CPU. The normal server still requires explicit operator enablement of CPU finishing. No engine reservation, model pull, provider quota or editor is involved in this step.
- The three outputs in order are `unreal.zip`, `asset.glb` and `character.glb`. Only the two GLBs may feed later GLB inputs. The project is source code. Generated packages, builds, receipts and gameplay saves stay on the workstation.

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

For an offline source build, use a private canonical job directory, a new output directory and Node.js 24 from a trusted, patched installation. The generator and verifier run from the TypeScript sources without npm installation. The packaged worker is also available as `dist/studio3d.mjs`. Neither route starts the editor.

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
