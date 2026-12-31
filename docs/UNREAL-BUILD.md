# Build and verify Lantern Quay in Unreal Engine 5.8

Start with the [source export](UNREAL-PLAN.md), its approved SHA-256 and the trusted YED1Z checkout that generated it. The ZIP contains C++ source, a local editor plugin, a prop and an animated character. The engine creates the level, assets, executable and rendered frames on your workstation.

| Target | Procedure | Evidence to keep |
| --- | --- | --- |
| Windows | [PowerShell and the installed SDK](#windows-pc) | Import evidence, native report, package and playtest log, optional frame review |
| Linux x64 | [Isolated build tool](#linux-x64-isolated-operator) | Stage logs, final version 2 receipt and independent visual review |

## Preparation

Use a licensed, trusted Unreal Engine 5.8 installation on a dedicated offline workstation. Install the C++ toolchain, SDK, target support and prerequisites first. Keep Epic sign-in and the installer outside the build environment. The build tool needs no account, token, server access, inference model or marketplace plugin. Reserve exclusive graphics access for rendering. Use a separate machine from inference and production services.

Run from the trusted repository root with Node.js 24.24.0 or a newer 24.x. The CLI uses built-in modules and the Studio generator. Save the approved archive as `Harbor.zip` for these examples.

```sh
node ops/studio-unreal/main.ts --plan
node ops/studio-unreal/main.ts --plan --archive Harbor.zip --render
```

The first command prints fixed Linux argument vectors. The second regenerates the source from both bounded GLBs and requires exact ZIP equality, including every native source file. Both leave the filesystem unchanged.

**Check provenance before compilation.** Compare `archiveSha256` against the independently authenticated Studio receipt. A checksum from the same unknown download cannot establish its origin. Never compile an arbitrary project or use a verifier supplied by an untrusted archive. Keep results private pending content, rights and platform review.

## Windows PC

Use a short local NTFS path, the Visual Studio C++ tools and Windows SDK supported by your installed engine. Work under a dedicated standard account offline, without credentials, cloud sync, unrelated workspaces or sensitive files. Windows native programs run with your account's permissions. Linux isolation applies only to `--run`.

### Verify and stage

Start PowerShell at the trusted checkout. Adjust the installation and ZIP paths. Enter the expected SHA-256 from the approved Studio output when prompted. Keep the same PowerShell window for all steps.

```powershell
$ErrorActionPreference = 'Stop'
$UE = 'C:\Program Files\Epic Games\UE_5.8'
$Zip = (Resolve-Path -LiteralPath '.\Harbor.zip').Path
$Sha = (Read-Host 'Approved Studio ZIP SHA-256').Trim().ToLowerInvariant()
if ($Sha -cnotmatch '^[0-9a-f]{64}$') { throw 'Invalid digest' }
if ((Get-FileHash -LiteralPath $Zip -Algorithm SHA256).Hash -ine $Sha) { throw 'Wrong ZIP' }
$Batch = Join-Path $UE 'Engine\Build\BatchFiles'
$Build = Join-Path $Batch 'Build.bat'
$Uat = Join-Path $Batch 'RunUAT.bat'
$Editor = Join-Path $UE 'Engine\Binaries\Win64\UnrealEditor-Cmd.exe'
$Version = Get-Content (Join-Path $UE 'Engine\Build\Build.version') -Raw | ConvertFrom-Json
if ($Version.MajorVersion -ne 5 -or $Version.MinorVersion -ne 8) { throw 'Require UE 5.8' }
foreach ($Tool in @($Build,$Uat,$Editor)) {
    if (!(Test-Path -LiteralPath $Tool -PathType Leaf)) { throw 'Incomplete engine installation' }
}
$Dir = Join-Path $env:LOCALAPPDATA ('Harbor-' + [guid]::NewGuid().ToString('N').Substring(0,8))
$Project = Join-Path $Dir 'Yed1zHarbor.uproject'
$Map = '/Game/Yed1z/Maps/Harbor'
node ops/studio-unreal/main.ts --extract --archive $Zip --approve $Sha --output $Dir
if ($LASTEXITCODE -ne 0) { throw 'Source verification or staging failed' }
Write-Host $Dir
```

`--extract` writes regenerated files to a new directory and starts no native tool. Review `Source`, `Config`, `Plugins\Yed1zStudio` and the project descriptor. If you have an independently verified, fully staged sample from the same Studio revision, you can instead point `$Dir` and `$Project` at a fresh copy of that sample. Do not mix existing binaries or generated data into the project.

### Build and import

```powershell
& $Build Yed1zHarborEditor Win64 Development "-Project=$Project" -WaitMutex -NoHotReloadFromIDE
if ($LASTEXITCODE -ne 0) { throw 'Editor build failed' }
$Headless = @('-unattended','-nop4','-nosplash','-NoSound','-nullrhi','-stdout','-FullStdOutLogOutput')
& $Editor $Project -run=Yed1zImport @Headless
if ($LASTEXITCODE -ne 0) { throw 'Import failed' }
$Evidence = node ops/studio-unreal/main.ts --verify-import --archive $Zip --approve $Sha --project $Dir --engine $UE
if ($LASTEXITCODE -ne 0) { throw 'Import verification failed' }
$Receipt = $Evidence | ConvertFrom-Json
if ($Receipt.version -ne 2 -or $Receipt.status -ne 'import-verified' -or
    $Receipt.archiveSha256 -cne $Sha -or $Receipt.executed -ne $false) { throw 'Unbound evidence' }
$EvidencePath = "$Dir.import.json"
if (Test-Path -LiteralPath $EvidencePath) { throw 'Evidence already exists' }
$Evidence | Out-File -LiteralPath $EvidencePath -NoClobber -Encoding utf8
```

### Read the import evidence

| Check | What passes |
| --- | --- |
| Source integrity | The read-only verifier regenerates the archive and compares all staged source files byte for byte. It checks the map, asset packages and receipt. Partial receipts or receipts older than the sources fail. |
| Source authority | The version 1 editor receipt retains legacy SHA-1 fields for compatibility. Only the authenticated SHA-256 authorizes the project. |
| Import identity | Version 2 evidence records archive and GLB SHA-256 values, editor receipt digest, package digests and engine details. The binding digest covers the archive, source art, engine version, import results and saved assets. |

Keep the full receipt with an independent record of build tools. A digest cannot authenticate the workstation or distinguish identical imports. Use a fresh project each time. If compilation changed a source, investigate and start over.

Open `Yed1zHarbor.uproject` in 5.8 and [inspect the map, materials, skeleton, animations and sequence](UNREAL-EDITOR.md). Test inputs and camera behavior in Play In Editor. Close the editor before unattended steps.

### Test and package for Windows

```powershell
$Reports = Join-Path $Dir 'Saved\HarborTests'
$Archive = Join-Path $Dir 'Saved\HarborPackage'
if ((Test-Path $Reports) -or (Test-Path $Archive)) { throw 'Use a fresh project' }
& $Editor $Project @Headless '-ExecCmds=Automation RunTest Yed1z.Harbor.Rules+Yed1z.Harbor.Assets;Quit' "-ReportExportPath=$Reports"
if ($LASTEXITCODE -ne 0) { throw 'Automation failed' }
$Report = Get-Content (Join-Path $Reports 'index.json') -Raw | ConvertFrom-Json
foreach ($Name in @('Yed1z.Harbor.Rules','Yed1z.Harbor.Assets')) {
    $Rows = @($Report.tests | Where-Object { $_.fullTestPath -eq $Name })
    if ($Rows.Count -ne 1 -or $Rows[0].state -ne 'Success' -or $Rows[0].errors -ne 0) { throw $Name }
}
& $Uat BuildCookRun "-project=$Project" -platform=Win64 -clientconfig=Development -build -cook "-map=$Map" -stage -pak -package -archive "-archivedirectory=$Archive" -nop4 -unattended -utf8output -noeditorbuild
if ($LASTEXITCODE -ne 0) { throw 'BuildCookRun failed' }
$Exe = Join-Path $Archive 'Windows\Yed1zHarbor\Binaries\Win64\Yed1zHarbor.exe'
$PlayLog = Join-Path $Dir 'Saved\Playtest.log'
$Play = Start-Process -FilePath $Exe -ArgumentList (@($Map,'-Yed1zPlaytest') + $Headless) -PassThru -RedirectStandardOutput $PlayLog
if (!$Play.WaitForExit(600000)) { throw 'Timed out. Inspect the running playtest before retrying.' }
$Play.WaitForExit()
$Out = Get-Content -LiteralPath $PlayLog -Raw
if ($Play.ExitCode -ne 0 -or $Out -notmatch '(?s)YED1Z_HARBOR_READY.*YED1Z_HARBOR_PLAYTEST_OK') { throw 'Playtest incomplete' }
```

Keep the entire packaged `Windows` directory. For an interactive run launch `Windows\Yed1zHarbor.exe` without the test flags. The automation exercise uses a headless renderer. Inspect the actual graphics on your PC.

### Render the sequence on Windows

Run this optional step on the graphics device you have reserved. The command uses the imported Level Sequence and the project’s Movie Render Queue preset.

```powershell
$Frames = Join-Path $Dir 'Saved\Yed1z\Frames'
if (Test-Path $Frames) { throw 'Use a clean render destination' }
& $Editor $Project $Map -game '-LevelSequence=/Game/Yed1z/Sequences/Harbor.Harbor' '-MoviePipelineConfig=/Game/Yed1z/Sequences/Output.Output' -RenderOffscreen -NoTextureStreaming -ResX=1280 -ResY=720 -NoSound -unattended -nop4 -stdout
if ($LASTEXITCODE -ne 0) { throw 'Render failed' }
if (@(Get-ChildItem -LiteralPath $Frames -Filter '*.png').Count -ne 90) { throw 'Wrong frame count' }
0..89 | ForEach-Object {
    $Frame = Get-Item -LiteralPath (Join-Path $Frames ('Harbor_{0:D4}.png' -f $_))
    if ($Frame.Length -lt 45) { throw 'Incomplete frame' }
}
```

Review the 90 PNGs at 30 fps. This is a silent three-second sequence. The PowerShell check covers the filenames, sizes and process exit. Inspect image content and timing separately. The Windows commands supply manual evidence and never issue the Linux operator receipt.

## Linux x64 isolated operator

Use a dedicated non-root account and a trusted, root-managed installed engine under `/opt`. Protect the entire engine tree against untrusted writes, including its SDK, plugins, scripts and libraries. The CLI checks the installed-build marker, version data, entry points and their parent directories. The operator remains responsible for authenticating the installation. Use a host with merged `/usr`, bubblewrap, prlimit, user namespaces, sufficient disk and memory quotas and a compatible Linux toolchain. Verify permissions, storage and resource headroom separately.

### Reserve a build volume and scope

| Resource | Required setting |
| --- | --- |
| Dedicated filesystem separate from system root | Up to 256 GiB total, at least 24 GiB free. Reserve the entire output tree for this build. |
| [cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html) leaf | Positive `memory.max` up to 64 GiB, `memory.swap.max` from zero to 8 GiB and positive `pids.max` up to 4,096. Unlimited values fail. |
| Individual file | At most 16 GiB |
| Time | Eight hours across all stages including rendering, shorter timeouts per child |

Check actual compiler needs on the target. Enforce these limits throughout the job. Cancellation can take longer than the deadline while a long read finishes. For a hard deadline apply a host timeout across the entire process tree. Windows manual execution requires independent controls.

```sh
node ops/studio-unreal/main.ts --check --engine /opt/UE_5.8
node ops/studio-unreal/main.ts --check --engine /opt/UE_5.8 --render
```

`--check` performs local file checks only. It never runs the binaries. A positive result leaves compiler compatibility, namespace support and GPU readiness untested. The rendering option checks for a local render device. Vulkan requires working system drivers.
The preflight reads the engine version and hashes the editor, build and UAT
launchers, UnrealBuildTool, AutomationTool, Bubblewrap and prlimit. Keep an
independent manifest of installed SDKs, compilers, engine files and drivers.
Launcher digests cannot identify every native library or prove the compiler
selected by Unreal. Record that selection from the private build log.

For a real build, set `APPROVED_SHA256` to the independent digest and
`BUILD_VOLUME` to an absolute private parent directory you own with mode
0700 on the dedicated filesystem. Start inside the bounded scope described
above. On a systemd user session with delegated controllers, one example is
`systemd-run --user --scope -p MemoryMax=64G -p MemorySwapMax=8G -p TasksMax=4096 -- bash`.
Confirm the limits are effective in that shell before proceeding. Choose a new output directory for each attempt. Omit `--render` to run the build and headless tests without opening a graphics device.

```sh
node ops/studio-unreal/main.ts --run --archive Harbor.zip \
  --approve "$APPROVED_SHA256" --engine /opt/UE_5.8 \
  --output "$BUILD_VOLUME/review-01" --render
```

The operator starts only fixed argument vectors inside bubblewrap. It creates private process and network namespaces, clears inherited variables, supplies a synthetic account and binds a private working tree. The installed engine and project source mounts are read-only. The namespace receives selected system tools and libraries. It has no host home, repository, display socket, SSH agent or Epic profile. Only the optional render stage receives graphics device access. It selects the first DRM render node or the designated NVIDIA device family, in that order. Verify that the selected device is the one reserved for the job. The operator cannot prevent use by another host account. Use a dedicated machine because native execution still shares the kernel, hardware, memory and storage.

| Stage | Required evidence |
| --- | --- |
| Compile | Linux x64 editor and plugin modules |
| Import | `work/Project/Saved/Yed1z/Import.json`, source fingerprints, expected animation names and serialized map, Blueprint, sequence and output preset |
| Automation | `work/Tests/index.json` with both named native tests successful, no failures or outstanding tests |
| Package | Development build, cook, stage, package and archive through UAT. Require a Linux x64 executable and cooked package data in `work/Package/Linux` |
| Playtest | Successful packaged process with the ready and completion markers in sequence |
| Optional render | Exactly 90 indexed PNGs at 1280 × 720, valid bounded decoding, nonuniform images and at least three distinct pixel buffers |

### Accept or repeat a build

A complete run writes `receipt.json` last. Check `render` for `verified` or `omitted`. Retain the private stage logs and version 2 evidence, including authorized ZIP, engine and tool digests, Node version, resource ceilings and import binding.

The build tool checks sources before each stage. Before issuing the receipt it rechecks the imported assets, executable, package data and tools. An interrupted import or stale source comparison stops the build. Missing evidence means an incomplete run. Keep the original source and failed log, resolve the cause and choose a new directory. Never reuse partial results as proof of a later run.

Complete [interactive gameplay review](UNREAL-GAME.md), visual review, performance testing and distribution review before accepting a release.

## Verification and references

`node --test tests/unreal-operator.test.ts` covers activation, source staging, file aliases, stale and incomplete evidence, resource ceilings, output path rejection, frame validation and missing tools. These Node tests do not compile Unreal or establish Windows or Linux runtime compatibility.

Epic documents the [Linux development environment](https://dev.epicgames.com/documentation/en-us/unreal-engine/linux-development-quickstart-for-unreal-engine?application_version=5.8), [native automation commands](https://dev.epicgames.com/documentation/unreal-engine/run-automation-tests-in-unreal-engine?application_version=5.8), [build and packaging operations](https://dev.epicgames.com/documentation/unreal-engine/build-operations-cooking-packaging-deploying-and-running-projects-in-unreal-engine?application_version=5.8) and [Movie Render Queue command line](https://dev.epicgames.com/documentation/unreal-engine/using-command-line-rendering-with-move-render-queue-in-unreal-engine?application_version=5.8). [UET](https://github.com/RedpointGames/uet) is a useful reference for separate engine build and test stages. This operator uses Unreal’s included tools directly.
