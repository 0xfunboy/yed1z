# Choose and recover credentials

[Documentation](README.md) · [First session](GETTING-STARTED.md) · [Reporting a problem](../SECURITY.md)

Start with one isolated trial user. Personal keys and the dashboard policy remain unchanged until an operator configures new behavior. A public status page can display aggregate measurements. Every state-changing action still requires authorization.

| Need | Credential | Removal |
| --- | --- | --- |
| Connect a control client or enroll a device | Personal key. Initial passkey enrollment also needs a separate invitation | Rotate the key and review all dependent clients |
| Sign in from a browser | Passkey for the existing user and roles | Revoke a device or reset the user's credentials. Both invalidate browser sessions and pending invitations |
| Automate inference | Expiring key scoped to the owner's inference rights and allowed models | Revoke by ID or let it expire |
| Continue a browser session | Session cookie valid for up to 12 hours | Sign out or revoke the user's sessions |

Use HTTPS and restrict the private listener. Protect operator shells, backup media and state directories. The CLI writes issued values once to standard output. Disable terminal recording and shell tracing. Keep personal keys and invitations separate. Never put secrets into support bundles, chat, logs or source control.

## Browser enrollment

Set the following properties in the private controller configuration. Preserve unrelated settings and use the exact origin visible to the browser. Restart in a maintenance window.

```json
{
  "publicOrigin": "https://control.example.invalid",
  "secureCookies": true,
  "passkeys": true
}
```

HTTP on the literal hostname `localhost` is accepted for local testing only. Keep both steps of the ceremony on one controller. Challenges live in memory for two minutes and are consumed on first use. Check `GET /api/health` for `passkeys: true`. Unsupported browsers retain the ordinary login form.

Run the matching CLI as the state owner with `YED1Z_STATE_DIR` and `USER_ID` set. The examples below run from a build root containing `dist/`. Stop the controller for offline administration, particularly revocation, to prevent cached authority in a running process or event stream.

```sh
node dist/cli.mjs credential-status --user "$USER_ID"
node dist/cli.mjs passkey-invite --user "$USER_ID"
```

1. Start the controller. In the login dialog, enter the personal key, expand **Add a passkey**, enter the invitation and select **Register passkey**. Complete both browser prompts. Invitations expire in ten minutes. A new one invalidates the previous invitation.
2. Sign out, choose **Sign in with passkey** and verify identity, projects and approvals. Check that a second trial account remains isolated.
3. Repeat with a new invitation on an independently recoverable device. Keep a recovery device offline. Two credential IDs alone cannot establish independence.
4. For a browser-only user, the operator may run `node dist/cli.mjs passkey-require --user "$USER_ID"`. This requires two credentials for the current origin and clears the user's sessions.

**Check editor access first.** Mandatory mode blocks personal-key login, bearer verification and VS Code control access for that user. Existing inference rights remain. Keep mixed accounts optional until desktop and automation clients have suitable independent access.

Mandatory users need a session less than five minutes old to change users, providers, accounts, target or server registrations, or conversation Full Access. Sign in again before a sensitive change. Policy applies to future requests. Drain jobs separately if a credential has been compromised.

### Authenticator compatibility

The browser uses discoverable, user-verified P-256 credentials with ES256 and no device attestation. A second signed assertion confirms possession after creation. The server checks the exact origin, RP ID, challenge, client type, credential ID, user handle, presence and verification flags, signature and counter. Zero-only counters are accepted. Nonzero counters must advance. The browser needs public-key and authenticator-data accessors and a user handle. This process makes no claims about manufacturer, hardware provenance or key synchronization.

## Lost device or origin change

```sh
node dist/cli.mjs credential-status --user "$USER_ID"
node dist/cli.mjs passkey-revoke --user "$USER_ID" --id "$DEVICE_ID"
node dist/cli.mjs session-revoke --user "$USER_ID"
```

For total device loss, verify identity through your recovery process and revoke sessions. Run `node dist/cli.mjs passkey-reset --user "$USER_ID"`. Mandatory policy stays enabled. Issue another invitation, enroll with the personal key and repeat the two-device check. A new hostname or port requires re-enrollment. Disabling the feature flag keeps mandatory policy in place.

After restoring a backup, revoke sessions, discard unused invitations and reconcile devices and inference keys revoked after the snapshot. Complete this review before reopening access.

## Short-lived automation

```sh
node dist/cli.mjs inference-key-issue --user "$USER_ID" --minutes 30
node dist/cli.mjs credential-status --user "$USER_ID"
node dist/cli.mjs inference-key-revoke --user "$USER_ID" --id "$KEY_ID"
```

Use the returned token with `Authorization: Bearer` or `X-API-Key` on inference requests. The maximum lifetime is 1,440 minutes and each owner can have up to 32 unexpired keys. The database stores a digest reference. These keys inherit their owner's inference rights and usage accounting. They cannot open a browser session, administer the service or run harness jobs. Use a dedicated least-privilege automation account.

## Verification

Run `node --test tests/access-controls.test.ts`. Repeat enrollment, sign-in, session revocation and lost-device recovery on the intended browser and authenticator. Test the proxy origin and check that all credential fields are redacted in logs. See the [WebAuthn specification](https://www.w3.org/TR/webauthn-3/) and [public-key accessor](https://developer.mozilla.org/en-US/docs/Web/API/AuthenticatorAttestationResponse/getPublicKey).
