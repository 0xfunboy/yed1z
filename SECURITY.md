# Reporting a security issue

If private vulnerability reporting is enabled, use the repository's **Security** tab to contact the maintainers privately. Otherwise request a private contact channel without describing the issue in a public thread.

Include the affected revision, client type, expected permission boundary and observed result. Use synthetic data. Omit credentials, cookies, user content, provider identifiers, private paths, network addresses and unredacted logs.

## For operators

- Limit the initial deployment to a private listener. Verify sign-in, authorization and recovery before widening access.
- Keep secrets out of the source tree, extension package and build logs. Revoke exposed credentials and review sessions and jobs still in progress.
- Test access with two independent trial identities. Confirm that each sees only authorized projects, files and usage records.
- Protect worker execution separately. Review command privileges, resource limits and the destination of generated files.
- Keep a verified restore point and the previous runtime. Reconcile interrupted writes before replaying a task.

See [credential recovery](docs/ACCESS-CONTROLS.md), [trust boundaries](docs/ARCHITECTURE.md) and the [dependency review](docs/DEPENDENCY-INVENTORY.md).
