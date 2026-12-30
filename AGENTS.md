# Working on YED1Z

This checkout contains self-hosted application source. Keep all operator settings, credentials, data, build products, private telemetry and release receipts outside the repository. Use reserved names and loopback fixtures for tests.

- Use TypeScript for gateway, web and extension changes. Preserve the existing boundaries between the inference catalog, the execution target and the release destination.
- Check authenticated ownership on every state change, upload, download, queued job and retained artifact. A public status page never grants a session or authorization to mutate state.
- Keep provider authorization explicit. Test with fixtures. Preserve personal account isolation and model routing for JSON and streaming requests.
- Treat generated Unreal source as code requiring review. Distinguish project preparation, import, native packaging and actual gameplay evidence.
- Keep Studio workers local and bounded. Preserve the protected 3D and Unreal entry points without adding external modules.
- Follow the [build guide](README.md) and [contributor handoff](HANDOFF.md). Include tests for failures and recovery. Update documentation in professional English and avoid claims about unobserved deployments.
