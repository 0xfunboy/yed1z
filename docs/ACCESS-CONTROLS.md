# Access controls and recovery

## Deployment choices

The default configuration preserves personal keys and the existing dashboard policy. No account is enrolled automatically. An anonymous dashboard displays aggregate status. Mutations still require authenticated authority. Keep the controller behind a trusted HTTPS endpoint. Restrict its private listener and protect backups, operator shells and command output as carefully as live state.

| Credential | Access | Revocation |
| --- | --- | --- |
| Personal key | Existing control clients, initial passkey enrollment with a separate invitation, and inference | Use the personal key rotation procedure and review dependent clients. |
| Passkey | Browser sign-in to the same user and roles | Revoke one device or reset all credentials for that user. Both actions invalidate existing browser sessions and outstanding invitations. |
| Inference key | The authenticated inference facade only, including the owner's allowed model list | Revoke its ID independently or wait for expiry. |
| Browser cookie | The current interactive session for up to 12 hours | Sign out or revoke the user's sessions from the CLI. |

Use an isolated trial user first. Never send invitations, bearer values, session cookies or the state directory through chat, telemetry, source control or support bundles. The CLI writes issued values once to standard output. Disable terminal recording and shell tracing. Keep each invitation separate from the personal key.

## Browser enrollment

Set these properties in the private controller configuration and restart in a maintenance window. Substitute the exact externally visible origin. Preserve every unrelated property.

```json
{
  "publicOrigin": "https://control.example.invalid",
  "secureCookies": true,
  "passkeys": true
}
```

HTTP on the literal hostname `localhost` is accepted only for local testing. Use a single controller for a ceremony. Challenges live in that controller's memory for two minutes and are consumed on first use. Check `GET /api/health` for `passkeys: true`. Unsupported browsers retain the ordinary login form.

Run the CLI as the state owner with the matching build and private state directory. Use a stopped controller for offline administration, especially for revocation, so old event streams and unrelated processes cannot retain cached authority. Commands below assume `YED1Z_STATE_DIR` is set and `USER_ID` is the existing user ID.

```sh
node dist/cli.mjs credential-status --user "$USER_ID"
node dist/cli.mjs passkey-invite --user "$USER_ID"
```

1. Start the controller. In the browser login dialog enter the personal key, expand **Add a passkey**, enter the invitation and select **Register passkey**. Complete both browser prompts. Each invitation expires in ten minutes. Issuing another invalidates its predecessor.
2. Sign out and choose **Sign in with passkey**. Confirm that the expected identity, projects and approvals are visible. Check an unrelated account remains isolated.
3. Issue a new invitation and repeat on an independently recoverable device. Keep a recovery device offline. Two credential IDs cannot prove the existence of two independent physical devices.
4. Only for browser-only control accounts, run `node dist/cli.mjs passkey-require --user "$USER_ID"`. This requires two credentials for the current origin and clears the user's sessions. It blocks personal-key login, bearer verification and control access through the VS Code extension for that user. Keep mixed desktop and automation accounts in optional mode until they have independent access. Existing inference access is preserved.

Mandatory accounts need a session less than five minutes old to change users, providers, accounts, target or server registrations, or conversation Full Access. Sign out and authenticate again before a sensitive change. Policy applies to future requests. Admission does not cancel in-flight jobs. Drain first if a credential has been compromised.

The browser uses discoverable, user-verified P-256 credentials with ES256 and no device attestation. A second signed assertion confirms possession after creation. The server checks the exact origin, RP ID, challenge, client type, credential ID, user handle, presence and verification flags, signature and counter. Zero-only counters are accepted. Nonzero counters must advance. Authenticators must support the browser public-key and authenticator-data accessors and return a user handle. This process makes no claims about manufacturer, hardware provenance or key synchronization.

## Lost device or origin change

```sh
node dist/cli.mjs credential-status --user "$USER_ID"
node dist/cli.mjs passkey-revoke --user "$USER_ID" --id "$DEVICE_ID"
node dist/cli.mjs session-revoke --user "$USER_ID"
```

If all devices are lost, verify identity through the operator's recovery process, revoke sessions, then use `passkey-reset --user "$USER_ID"` with the same CLI. Mandatory policy stays enabled. Issue a fresh invitation, re-enroll with the personal key, and repeat the two-device check. A new hostname or port requires re-enrollment. Disabling the feature flag never removes mandatory policy. After a restore, revoke all sessions, discard unused invitations and reconcile any device or inference key revoked since the recovered snapshot before opening access.

## Short-lived automation

```sh
node dist/cli.mjs inference-key-issue --user "$USER_ID" --minutes 30
node dist/cli.mjs credential-status --user "$USER_ID"
node dist/cli.mjs inference-key-revoke --user "$USER_ID" --id "$KEY_ID"
```

Use the returned token as `Authorization: Bearer` or `X-API-Key` on inference requests. The maximum lifetime is 1,440 minutes and the limit is 32 unexpired keys per owner. The database stores a digest reference. These keys inherit the owner's inference rights and usage accounting. They cannot open a browser session, administer the service or run harness jobs. Use a dedicated least-privilege owner for automation.

## Verification

Run `node --test tests/access-controls.test.ts`. Repeat enrollment, sign-in, session revocation and lost-device recovery on the intended browser and authenticator before enforcing policy. Test the deployment's proxy origin and verify that logs redact all credential fields. See the [WebAuthn specification](https://www.w3.org/TR/webauthn-3/) and [browser public-key accessor](https://developer.mozilla.org/en-US/docs/Web/API/AuthenticatorAttestationResponse/getPublicKey).
