# Play Lantern Quay in Unreal Engine 5.8

Carry a signal pack from the chest to the tide gauge. This single-player scene uses the supplied skeleton and motion clips for the keeper and displays the supplied prop on the gauge. The game constructs the pier, lighthouse and chest locally.

[Controls](#controls) · [Change the game](#design-and-extension-points) · [Verify a build](#validation-and-release-boundary)

## Open a project

| Starting point | Next action |
| --- | --- |
| Studio source archive | Keep the ZIP, approved digest and matching checkout together. Follow the [workstation guide](UNREAL-BUILD.md) to verify and stage a fresh copy. Inspect the project and plugin sources before running them. |
| Verified sources | Build `Yed1zHarborEditor` for Win64 or Linux in Development. Run `-run=Yed1zImport` once. Require success and inspect `Saved/Yed1z/Import.json` for the level, Blueprint, materials, sequence and imported content. |
| Imported map | Open `/Game/Yed1z/Maps/Harbor` and start Play In Editor. The dock, guide, lights, physics and equipment appear at play time. |
| Packaged game | Run `Yed1zHarbor` with its complete staged content. Omit automation and headless flags for interactive review. Keep development builds private. |

## Controls

| Input | Effect |
| --- | --- |
| WASD, arrows or left stick | Move relative to the fixed camera heading. Diagonal speed is capped. |
| E or bottom face button | Reach for a nearby objective. Follow the floating brass marker. |
| Mouse wheel | Adjust the chase camera between 5.1 and 10.4 m. |
| Q | Toggle extra scenery, dynamic sun shadows, gauge light and optional delivery effects. |
| R | Restart at the spawn point and save the cleared quest. This replaces valid progress. |

### Complete and replay a delivery

1. Walk forward to the brass-banded chest. Press E and watch the lid open. One pack should appear.
2. Move right around the chest and follow the marker to the pedestal. Press E again. Inventory should clear, the gauge should confirm delivery and the marker should circle the completed station.
3. Reload. The keeper returns to the entrance. Inventory, objective and lid position should reflect the saved quest stage. Use R only when ready to overwrite that progress.

**Save isolation.** Local slot `Yed1zHarbor_v1`, user index 0, stores only quest stage and format version. An invalid or unreadable slot disables writes and displays a warning. Play can continue. Preserve the affected save for diagnosis and switch to a fresh profile. Different generated projects share a project name and may share the platform save directory. Isolate profiles for independent sessions.

## Design and extension points

- `Source/Yed1zHarbor/Public/HarborRules.h` owns the two transitions, reach timing, world obstacles, input normalization and unattended route. The reach lasts 1.25 seconds. At 0.625 seconds the keeper must be within 139 cm of the intended station. Leaving range before contact cancels the action. Duplicate activations during a reach cannot duplicate inventory.
- `AHarborKeeper` uses character movement, a 34 cm capsule, an overhead spring arm, and [local ability activation](https://dev.epicgames.com/documentation/unreal-engine/API/Plugins/GameplayAbilities/UAbilitySystemComponent/TryActivateAbilityByClass?application_version=5.8). The ability requests a validated interaction from the game mode. No multiplayer or dedicated server is required.
- The [asset registry](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/AssetRegistry/IAssetRegistry/GetAssetsByPath?application_version=5.8) resolves cooked assets under `/Game/Yed1z/Generated/Character` and `Prop`. The keeper requires at least 21 bones, a `Chest` attachment and matching positive-duration Idle, Walk, Turn and Reach clips. [Single-node playback](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/USkeletalMeshComponent/PlayAnimation?application_version=5.8) selects Idle, Walk or Reach. Movement turns the capsule. Turn and any imported retarget clips remain available to the animator. Check the character facing, foot contacts and pack in the target renderer. A keeper Blueprint subclass can adjust `MeshYaw`.
- `AHarborDock` batches colored box faces into [procedural mesh sections](https://dev.epicgames.com/documentation/unreal-engine/API/Plugins/ProceduralMeshComponent/UProceduralMeshComponent?application_version=5.8). The editor builds a two-sided vertex-color material with the [material editing library](https://dev.epicgames.com/documentation/unreal-engine/API/Editor/MaterialEditor/UMaterialEditingLibrary?application_version=5.8). Analytic box collision keeps the player on the pier. The chest has its own hinge transform. The pedestal fits the prop to a 64 cm span. A damped physical buoy follows a moving mooring point. The AI-controlled guide steers directly above the next objective and needs no navigation mesh.
- `/Game/Yed1z/Blueprints/BP_Harbor` inherits `AYed1zHarborMode`. Implement `OnHarborReady` and `OnDeliveryChanged` to drive additional cues. Read `QuestStage` and `CarryingPack` for the initial and restored state. Use `ResetDelivery` and `ToggleDetail` for menu controls. Assign an original local Niagara system to `DeliveryEffect` to emit optional cues at contact. Keep its references cookable. The default project has no dependency on a marketplace effect.
- To extend the source generator, edit the static templates under `ops/studio3d/unreal/runtime*.ts`. Treat the two GLBs strictly as data. Rebuild and reapprove archives after any template change. Use a separate working copy for manual Blueprint and level edits.

## Validation and release boundary

### Check portable rules

Run `node --test tests/unreal-runtime.test.ts` from the source checkout. When a C++20 compiler is available, the tests exercise the generated rules at 471 rates from 10 through 480 Hz. They check collision extents, canceled reaches, repeated input, lid timing, inventory and save validation. A missing compiler skips the native rules exercise. This mathematical movement model leaves Unreal collision, rendering and device input for native review.

### Check the imported and packaged game

1. Require passing reports for `Yed1z.Harbor.Rules` and `Yed1z.Harbor.Assets`. The latter requires the rig, clips, prop and vertex material. Any fallback geometry or missing asset warning disqualifies a release.
2. Run the packaged Development build with `-Yed1zPlaytest` and an independent timeout. This switch ignores saves, moves the actual keeper through the ability paths and verifies the worn and removed pack, two transitions and the open hinge. Shipping disables it.
3. Require a zero exit and `YED1Z_HARBOR_READY` followed by `YED1Z_HARBOR_PLAYTEST_OK`. Missing content, a failed assertion or an incomplete journey after 40 simulated seconds emits `YED1Z_HARBOR_PLAYTEST_FAILED` and requests a nonzero exit.

Record the exact UE patch, platform, compiler, archive digest, import receipt, test report, package evidence and playtest log. Review the normal renderer, camera framing, collision around the four boundaries, chest, crates and pedestal, input devices, both detail settings, animation alignment, reset and persisted state separately. The source generator and standalone tests do not provide evidence of an engine build or visual acceptance.

The runtime implementation is original. [GASDocumentation](https://github.com/tranek/GASDocumentation) and [Action Roguelike](https://github.com/tomlooman/ActionRoguelike) informed the review of local ability ownership and gameplay responsibilities. Neither repository is bundled or required.
