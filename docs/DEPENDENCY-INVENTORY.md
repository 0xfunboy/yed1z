# Audit build inputs and optional tools

Use this inventory to answer three questions before distribution. Which packages entered the executable? Which components must the host supply? Which licenses and integrity records should accompany the release? Review the source lock, the packaged files and the actual host independently.

| Decision | Evidence |
| --- | --- |
| Accept a dependency update | Reviewed lockfile diff, integrity values, license records and tests |
| Accept a runtime or VSIX | Reproduced package contents, digest and matching source revision |
| Enable a creative worker | Installed tools and models, required rights, versions and a bounded test job |

## Reproduce the offline report

Start from the reviewed checkout with its locked build dependencies installed.
Use the Node version required by [package.json](../package.json). Set
`EVIDENCE` to an empty private directory outside the source tree.

```sh
node scripts/studio-dependencies.ts --check
node --test tests/studio-dependencies.test.ts
npm run --silent audit:bundles > "$EVIDENCE/bundles.json"
```

The [auditor](../scripts/studio-dependencies.ts) runs esbuild in memory and
reads local files. It performs no installation, registry query or lockfile
upload. It checks the installed name and version of each npm package that
contributes code. It rejects missing versions, integrity strings or license
declarations, a stale media license record and third-party package imports
in the protected 3D and Unreal entry points.

- `inputSha256` identifies both lockfiles, the media license evidence and the
  [notices](../THIRD_PARTY_NOTICES.md) used for this report.
- `modules` covers 63 entries in the [root lock](../package-lock.json).
  Ten are direct dependencies. The 26 optional entries include platform
  alternatives. Only esbuild declares an install script. The offline build
  uses the selected platform package and installs with `--ignore-scripts`.
- `mediaLock` covers 32 entries in the [media lock](../ops/media/package-lock.json),
  including 28 optional entries. This separate worker loads sharp 0.35.6
  externally. Review the selected native binding and libvips build for the
  target platform. Some package declarations include LGPL terms.
- Each entry gives the package URL, version, lock location, integrity, declared
  license and its source. `direct`, `dev`, `optional` and `installScript` describe
  the lock. `bundledBy` lists the entry points containing code from that package.
  A development dependency can ship in the runtime.
- `bundled` reports package contributions and visible external imports
  for 14 entry points. Node built-ins are omitted. These are source analyses.
  Release file hashes still come from independent artifact checks.

## Trace each entry point

| Entry point or delivery | Bundled or external components |
| --- | --- |
| Server | Pi Schema 1.9.1, parse5 8.1.1, entities 9.0.0, saxes 6.0.0 and xmlchars 2.2.0 |
| CLI | Pi Schema 1.9.1 |
| TypeScript execution worker | TypeScript 5.9.3. Upstream code optionally attempts to load `source-map-support` and tolerates its absence. The build copies the TypeScript license, third-party notices and ES5 declarations. |
| Web client, including the extension webview | Marked 18.2.1 |
| VS Code extension entry point | yauzl 3.4.0 and pend 1.2.0. VS Code provides the external `vscode` module. |
| Media worker | External sharp installation under the media lock |
| 3D generator, Unreal operator, shot worker, node bridge, runner, native updater, cockpit and classic HUD | No third-party npm contributions detected. Some operations invoke separate host tools. |

The [build](../scripts/build.ts) copies the third-party notices into both
`dist` and `vscode/dist`. Check the packaged copies before release. Keep
the TypeScript notices with the worker. The project license covers eligible
original code. A registry declaration alone cannot replace upstream notices.

## Optional software and data outside the npm inventory

| Operation | Components to identify in private release evidence |
| --- | --- |
| Gateway and inference | Node runtime, OS, OpenSSH and any enabled adapter, provider CLI or model server. Inventory the selected engine, drivers, model revision, weights, quantization and tokenizer separately. The optional [native HTTP bridge](../integrations/native-http/legacy_entry.py) also uses Python. |
| [Studio CPU finishing](STUDIO-OPERATIONS.md) | Linux, Bubblewrap, prlimit and the selected workers. Record enabled recipes and the actual worker digests. |
| Image, video and mesh workers | ComfyUI, Python, PyTorch, ROCm, codecs, FFmpeg, ffprobe and ZIP tools as applicable. Record the [image and video weights](../ops/media/weights.json), the separate [TripoSR environment](../ops/media/TRIPOSR.md) and [mesh weights](../ops/media/tripo-weights.json). |
| [Shots and VFX](STUDIO-SHOTS.md) | FFmpeg and ffprobe. Optional depth and mask work uses ONNX Runtime, Depth Anything V2 Small and U²-Net P. The separate OTIO utility exchanges files with compatible editors. |
| [3D and games](STUDIO-3D.md) | Optional Blender and Godot installations, templates, engine notices, validation tools and export platform. Keep test readers separate from shipped assets. |
| [Motion generation](STUDIO-MOTION.md) | Private Kimodo and SOMA kit, Qwen embedding model, adapter, environment, tool versions and model terms. Numeric motion input can be supplied independently. |
| [Unreal](UNREAL-BUILD.md) | The generator and workstation operator use project code and Node built-ins. Building the project requires an authorized Unreal 5.8 installation, built-in editor modules, compiler, SDK and tools. Rendering additionally requires compatible graphics drivers and a device. No engine distribution is part of the source ZIP. |

## Verify the extension package

The [VSIX writer](../scripts/vsix-writer.ts) assembles the reviewed YED1Z
extension from a finite file list with Node built-ins. An independent ZIP
reader compares entry names and contents to the staged tree. This process
does not sign, publish or automatically deploy an extension. Verify both
the archive and a disposable VS Code installation before distribution.

A registry check on 30 December 2026 flagged the former packaging path
through `minimatch` in the [first advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249)
and [second advisory](https://github.com/advisories/GHSA-c859-jr93-m5j4).
Removing the external packager reduced the root lock from 194 to 63
entries. The remaining packages kept their versions and integrity records.
The refreshed root and media lockfiles returned zero known advisories on
that date. Native software, weights, operating systems and future advisories
need separate review.

## Refresh and qualify

The media lock omits all 32 license fields. For each locked public package,
the [supplement](../scripts/media-licenses.json) records the license declared
by the [npm registry](https://registry.npmjs.org/) for the same name and
version after matching `dist.integrity` to the lock. On any media lock change,
review each public version record individually in an approved environment.
Stop on missing or conflicting metadata. Confirm each name occurs only once,
refresh the declarations and the SHA-256 of the exact lock bytes, then review
the diff and rerun the tests. Keep private package identifiers and lockfiles
out of external requests.

Retain the JSON with the release revision, independent artifact digests and
a list of actual native tools, packages, drivers, models and assets enabled
for the deployment. Compare the platform-specific installation with the
approved inventory. Check package bytes, provenance, source obligations,
rights and current advisories separately. The offline report cannot attest
to installed file integrity, dynamic imports, system libraries, model rights,
vulnerability status or the provenance of the release itself.
