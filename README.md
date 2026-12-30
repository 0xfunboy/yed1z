# YED1Z

YED1Z combines a self-hosted inference gateway, task coordination, a browser workspace and a VS Code extension. Studio adds local media workflows and can generate a project for Unreal Engine. The repository contains source code, tests, lockfiles, documentation and application assets. You supply infrastructure, provider accounts, model weights and any licensed creative tools.

## Build and test

Use Linux with Node 24.24.0 or a newer 24.x release. Some integration tests use Python 3, Git, Poppler, Bubblewrap, unprivileged user namespaces and a systemd user session. See the [verification workflow](.github/workflows/verify.yml) for the full environment.

```sh
export YED1Z_BUILD_DIR="$(mktemp -d)"
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run smoke
npm run package:vsix
npm run verify:reproducible
```

The runtime appears under `$YED1Z_BUILD_DIR/dist` and the local extension under `$YED1Z_BUILD_DIR/artifacts`. The last command builds a second copy and compares both builds. It does not certify a remote release.

## Start a private instance

Run these commands from the same shell in a private terminal. Save the initial administrator credential in a password manager. The state directory contains sensitive files and must remain outside the checkout.

```sh
umask 077
export YED1Z_STATE_DIR="$(mktemp -d)"
node "$YED1Z_BUILD_DIR/dist/cli.mjs" init --name admin --config examples/strix-cluster.json
node "$YED1Z_BUILD_DIR/dist/server.mjs"
```

Visit `http://127.0.0.1:8081/control` on the same host. The example uses loopback with an empty provider and execution inventory. Move to a persistent protected state directory for ongoing use. Review authorization, TLS, backups and resource controls before enabling network access. Configure your own providers, targets and SSH host keys. The VS Code client includes a non-routable sample domain. Choose the custom gateway option and supply your own HTTPS endpoint. Public builds have no hosted update channel.

## Guides

- [Access controls](docs/ACCESS-CONTROLS.md)
- [Studio setup and private settings](docs/STUDIO-OPERATIONS.md)
- [3D assets and games](docs/STUDIO-3D.md)
- [Shots and VFX](docs/STUDIO-SHOTS.md)
- [Unreal Engine workstation build and verification](docs/UNREAL-BUILD.md)
- [Dependency inventory](docs/DEPENDENCY-INVENTORY.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)

## License

The [0xfunboy Non-Commercial License](LICENSE.md) applies to the project. Commercial use requires separate authorization. Third-party components retain their own licenses.

## Source releases

RC19 adds optional browser passkeys, short-lived inference keys and stronger import checks for the Unreal workstation operator. The [changelog](CHANGELOG.md) covers the Studio releases. Use the [Unreal design notes](docs/UNREAL-PLAN.md) to understand the generated project and the native checks still required.

This branch distributes source and tests. Generate your own runtime, extension package and integrity records. Example host names use reserved domains. Set your own endpoints and provision the worker settings described in the operator guide. This source update does not install a server, distribute model weights or update an existing client.

For private reports use GitHub's private vulnerability reporting feature when enabled. Omit credentials, conversation data, machine names and network addresses from public issues.
