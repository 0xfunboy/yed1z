# Source release notes

These notes describe available source. Use the actual runtime digest and installed extension checksum to identify a deployment.

## RC19 monitor privacy update

The public dashboard uses system fonts and makes no third-party font request. The operator controls use local event listeners. The dashboard policy now accepts scripts only from its own origin. This change affects the gateway and classic dashboard. Verify the VSIX checksum before considering an editor update.

## Main after the initial RC19 qualification

- Group related repositories in the Git view. The optional filter recognizes both direct project modules and the earlier layout. Check the directory and branch again before synchronizing.
- Find the [evaluation workflow](docs/EVALUATION.md), [setup instructions](docs/GETTING-STARTED.md) and [technical guides](docs/README.md) from the product overview.
- Use the revised English API tables in the browser and VS Code. The [API guide](docs/API.md) covers routing budgets, interrupted work and consent. Rebuild both clients to embed the updated text.

## 1.0.0-rc.19 · 30 December 2026

**Identity and recovery.** Optional browser passkeys support device revocation, recovery and per-account enforcement. Expiring inference keys let an owner grant time-limited API access.

**Studio.** Operator settings select workers and peers. A process-held lock protects a media job. Tracking failures close suspended decoder streams. Unreal import checks cover approved asset hashes, tool identities and aggregate Linux build limits.

**Builds.** The offline VSIX writer uses Node built-ins. The build lock drops 131 entries. CI pins actions and the build runtime. The dependency review includes package provenance and XML parser notices.

## 1.0.0-rc.18 · 30 December 2026

Studio generates a native Unreal Engine source project and an offline workstation operator. The owner supplies a licensed editor and compiler. Review [native acceptance](docs/UNREAL-BUILD.md) before treating an export as a playable build.

## 1.0.0-rc.17 · 30 December 2026

Studio adds private, versioned 3D and multimedia workflows, reproducible exports and retention controls. Start with [worker setup](docs/STUDIO-OPERATIONS.md).
