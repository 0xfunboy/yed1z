# RC2 · execution, quarantine and artifact delivery

This document describes the implemented RC2 contracts. Fixture tests exercise real files, SQLite, HTTP and child processes; they do not attest your SSH network, application deployment scripts or production engines.

## 1. Workspace quarantine uses the existing durable journal

The coordinator checks every unresolved operation before admitting a writer. `RunOperation.resource` records the machine identity and canonical workspace path at dispatch. New runs, other project IDs and overlapping parent/child paths are subject to the same check. Local symlink aliases and missing child directories resolve through the closest existing ancestor. A disjoint workspace can continue.

The operation journal remains the authority. There is no second quarantine database to become inconsistent with a restored backup. Restart recovery converts interrupted mutations into `uncertain`; subsequent guards read those durable records. An old unresolved operation whose target identity can no longer be reconstructed fails closed until reconciled. Keep old target definitions available during migration.

Machine identities are operator-owned. Use the same `resourceMachineId` for target aliases which reach the same physical host, including a local target and an SSH alias of that host. Without an explicit identity, local targets share the coordinator's hostname and SSH targets share `nodeId`. On SSH nodes the runner additionally canonicalizes real paths and enforces admission across processes. Symlink aliases on a remote machine must use the same runner state directory and physical identity.

Reconciliation requires an explicit `executorStopped: true` and an evidence note. An outcome such as “not applied” is insufficient while the old executor may still run. Existing historical reconciliations remain historical records; they are not retroactively invalidated. A reader may still inspect a quarantined resource. No operation is replayed automatically to discover whether it happened.

## 2. Source identity and artifact identity are separate

`snapshot` now returns:

```json
{
  "digest": "source-and-git-sha256",
  "gitCommit": "optional-git-commit",
  "artifactDigest": "deployable-content-sha256"
}
```

The source digest keeps its existing semantics. The artifact digest includes `dist`, `build` and `.next`. It covers ordered file paths, content, byte count and executable bits, and directory entries. It excludes credentials, `.git`, dependencies such as `node_modules` and managed worktrees. A symbolic link in the deployable tree is rejected; materialize its intended contents explicitly. The current bound is 30,000 entries and 512 MiB. Artifacts exceeding it need an operator-approved external image/object-store adapter rather than a silently partial digest.

The verification receipt and its approval digest include the artifact identity. A legacy receipt with only a source digest cannot authorize a release. Reverify it with the new coordinator and runner.

### Snapshot deployment recipe

A deployment opts into the new execution directory and version health:

```json
{
  "id": "production",
  "label": "Production",
  "verify": ["test", "build"],
  "steps": ["publish"],
  "artifact": { "mode": "snapshot" },
  "health": {
    "url": "http://127.0.0.1:3000/health",
    "expectedStatus": 200,
    "version": { "header": "X-Yed1z-Artifact" },
    "attempts": 5
  },
  "rollback": ["restore-previous"]
}
```

Alternatively use `"version": {"jsonField": "release.artifactDigest"}`. Exactly one selector is required. The value returned by the running application must equal the 64-character SHA-256 of the approved artifact. A generic HTTP 200 or `ok` text is no longer sufficient.

Before approval, the controller builds a private copy of the exact artifact bytes, fsyncs the files and freezes the input tree. Deployment commands run with that snapshot as their working directory. Normal edits to the original checkout after the final check cannot change what those commands read. A change during approval is rejected before publication. The deployment command receives only these extra values in its otherwise restricted environment:

- `YED1Z_ARTIFACT_ROOT`: the snapshot directory, also the default command cwd.
- `YED1Z_ARTIFACT_DIGEST`: the exact approved artifact identity.
- `YED1Z_ARTIFACT_MANIFEST`: a JSON manifest for packaging or copying.
- `YED1Z_PREVIOUS_ARTIFACT_DIGEST`: the previous healthy running identity, or an empty string if it could not be attested.

Publish from this directory into an operator-configured destination outside the workspace. Preserve the digest in the installed release and expose it from the running application's health endpoint. Do not rebuild after approval, read from an absolute mutable checkout, or write publication markers into the frozen input directory. A changed artifact needs a new verification and approval. Use deterministic builds: a pre-release verification that produces different bytes invalidates the old receipt.

These are trusted operator recipes. Read-only file permissions and a copied directory are not an OS sandbox against a malicious script running as the same Unix user. Such a script could deliberately bypass its contract. Deploy recipes should be reviewed and separately sandboxed if untrusted users are ever allowed to define them.

### Health and rollback

The controller samples the previous healthy artifact identity before dispatch. Post-deploy health must report the new identity. After rollback, health must report the previous identity again. Successful rollback commands with an unknown previous identity are recorded as `unverified`, never `succeeded`. HTTP 200 with a wrong identity is a failed release.

A cancelled/timed-out deployment step, lost connection or exception after dispatch is uncertain. The controller does not run another release or blindly repeat previous steps. A local release and a remote release both persist step intent before dispatch when integrated with their journal. Completed step receipts, version observations, the manifest and the source identity are available to the delivery evidence.

## 3. SSH runner protocol 2 and durable receipts

Upgrade the coordinator and each `dist/runner.mjs` together. The new coordinator first sends `hello` with protocol 2 and the configured generation. It sends no operation until the peer confirms support for durable receipts, workspace admission, frozen artifacts, version health and step receipts. An old runner rejects this harmless negotiation before receiving a `start` command. The new runner refuses an old client's unnegotiated mutation. Read-only legacy operations remain available for diagnosis.

Node configuration chooses `stateDirectory`, or each target can choose `runnerStateDirectory`. Keep this directory outside every editable workspace root. Its default is the service user's `~/.local/share/yed1z-runner`. It contains a SQLite/WAL journal with full synchronous writes. Back it up consistently along with the node configuration, and preserve it during runner upgrades. Deleting it discards the node's unresolved-operation protections.

Every mutation carries the coordinator's stable `operationId`. Admission and the initial receipt are committed before execution. A repeated ID with the same request returns its completed receipt without running again. A changed payload with the same ID is rejected. A running or uncertain ID is never rerun. Other mutations on an overlapping resource are blocked, even from another SSH client/process. There is no lease timeout which silently frees an uncertain workspace.

For commands, a Node launch gate records the child process group durably before the child receives permission to execute the configured argv. Step intent is also recorded before each deployment or rollback command. A lost SSH reply can be investigated by querying the original operation ID. The runner rejects reconciliation while its original process or a recorded child process group is still running. Kernel zombies are not counted as executing work.

Arbitrary command recipes can deliberately detach into a different session or delegate to an external service. Process-group checks cannot prove that those external effects have stopped. The operator's required evidence must cover such services too; use a dedicated service adapter or container/VM boundary for stronger guarantees. This protocol does not claim exactly-once execution of arbitrary commands.

### Controller generations

`runnerGeneration` is a positive integer, default 1, configured on both ends. Bump it for an operator-controlled coordinator cutover. The journal remembers the highest accepted generation and refuses older controllers. Observing a new generation does not kill an already running external command; that resource remains reserved/uncertain until termination is confirmed. This is not an automatic high-availability election.

### Inspect or reconcile a receipt

The coordinator can use the normal execution adapter with these operations:

```json
{"kind":"receipt","operationId":"op_original_id"}
```

```json
{
  "kind":"reconcile_receipt",
  "operationId":"op_original_id",
  "outcome":"applied",
  "note":"Inspected the installed artifact and confirmed every executor stopped.",
  "executorStopped":true,
  "actorId":"authorized-operator-id"
}
```

The coordinator performs node reconciliation before clearing its own uncertainty. A missing node receipt or a still-running child is an error requiring inspection, not an instruction to retry the original command. Native Codex/Antigravity turns are tracked by the coordinator's native journal and are not misrepresented as SSH runner receipts.

An RC1 operation predating durable runner IDs has no node receipt to query. The coordinator labels its reconciliation as manual legacy evidence, requires the same explicit stop confirmation, and does not invent a node attestation. A completed protocol-2 receipt can attest a lost reply without rerunning the command; its original success/failure state remains in the node journal.

## 4. Migration and rollback

1. Drain or pause active missions and reconcile existing uncertainties before changing control authority.
2. Save the coordinator state/configuration and each node's runner journal. Keep the old runtime separately.
3. Upgrade the runner bundles, preserving node state directories. Match physical identities, canonical roots and generation values across aliases.
4. Update deployment recipes to consume the frozen input cwd. Add health reporting of the installed artifact SHA-256 and validate rollback identity.
5. Reverify previously prepared releases; their old approvals do not identify compiled artifacts.
6. Exercise the controlled cases below before promoting the new runtime on the application target.

To roll back the software, stop the new coordinator and reconcile any effects it initiated. Restore the matching runtime and a coherent prior state backup, retaining a separate copy of the current evidence. Do not send legacy mutations into an upgraded protocol-2 runner or delete a receipt just to bypass its quarantine. Node and coordinator versions must remain compatible throughout a rollback.

## 5. Automated evidence and cluster gates

Run from the repository root:

```bash
npm run typecheck
node --test tests/execution.test.ts tests/execution-regression.test.ts tests/control-plane.test.ts
```

The regression suite proves artifact tamper rejection, copy isolation during a source race, wrong-version HTTP 200 rejection, rollback identity, canonical aliases/overlap, quarantine appearing during approval, node protocol negotiation, durable duplicate receipts, resource reservation after a lost result, termination checks and generation fencing. The coordinator tests cover a new mission after restart, an independent RC, explicit reconciliation and compiled-artifact drift.

Repeat with actual node configuration and trusted fixture workspaces:

- Two SSH aliases and two project IDs address one canonical workspace; only one writer enters.
- Kill a control connection after the command starts; query its receipt through a fresh connection and verify that another run is blocked.
- Confirm the command and all delegated workers stopped, then reconcile the exact ID. A disjoint workspace must continue throughout.
- Install a canary artifact, return a deliberately wrong health identity, and verify restoration of the previous identity.
- Change only the compiled bundle after verification and during approval; no altered byte may be installed.
- Upgrade coordinator generation while an old operation is active; the old controller must not dispatch another step and the new controller must respect the occupied resource.

No real cluster, OAuth account or production target was accessed for these fixture tests. Their live results belong in the release handoff, separately from the automated suite.
