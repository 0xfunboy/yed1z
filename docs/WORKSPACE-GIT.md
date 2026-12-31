# Review and synchronize a Git checkout

[Server setup](WORKBENCH-SERVER-2026-11-30.md) · [Repository filter](GIT-PROJECTS.md) · [API guide](API.md)

A chat can refer to a different directory from the one visible in the editor. Before sending a commit, compare the **server, directory, origin, branch and commit** in the confirmation with the checkout you intend to change. Two branches can point to the same commit.

| Where you are working | Available actions |
| --- | --- |
| Local VS Code folder | Use the editor's native Git controls for that checkout. |
| Bound project root on a server | An authorized operator or administrator can inspect the checkout and synchronize with an approved HTTPS origin. |
| Conversation inside a subdirectory | Inspect only that checkout. The root's profiles, origins and receipts stay private. Return to the root to synchronize. |

## Check the remote before publishing

1. Read the current Git state. Choose a personal profile for the approved origin. Check that the selected repository is writable and the index and working tree are clean.
2. Select **Check remote**. Keep the returned `profileId`, `repository`, `branch`, `head` and `remoteHead` together. A missing remote branch has an empty remote head.
3. Review the local changes and both commit IDs. Only after explicit confirmation, use the inspected values for the push. In a chat, include the current `expectedWorkspace` in every request.
4. If the branch, profile, folder or remote has changed, refresh and inspect again. Check the receipt after completion. For an uncertain result, compare the actual references before reconciling.

This example constructs the request from an inspection result after the user confirms publication. Keep the token out of the request and application logs.

```js
const push = {
  action: "push",
  profileId: inspection.profileId,
  repository: inspection.repository,
  branch: inspection.branch,
  expectedHead: inspection.head,
  expectedRemoteHead: inspection.remoteHead,
  confirm: true
}
```

## Choose a synchronization action

Provide `action` and the selected `profileId`. Path parameters in the reference below stand for IDs in the current session.

| Action | Additional fields | Effect |
| --- | --- | --- |
| `inspect` | None | Reads the branch and both heads without updating the checkout. |
| `clone` | `repository`, `branch` | Requires an empty directory and an existing remote branch. |
| `fetch` | `repository`, `branch`, `expectedHead` | Updates the tracking reference. Local edits may remain. |
| `pull` | Same fields as fetch | Advances a clean checkout by fast-forward only. |
| `push` | Same fields as fetch, plus `expectedRemoteHead` and `confirm: true` | Publishes the reviewed commit. A separate push URL blocks this action. |
| `reconcile` | `operationId`, `executorStopped: true`, `note` | Resolves an uncertain receipt after the executor has stopped and the observed state matches an allowed outcome. |

When histories diverge, review and integrate them in a trusted checkout. Fetching alone leaves the working tree unchanged. Never confirm an unexpected remote or use reconciliation to repeat a push.

## Conversation and project endpoints

| Request | Description |
| --- | --- |
| `POST /api/conversations/:id/git/state` | Send `expectedWorkspace` to inspect the chat checkout. A nested folder returns read-only state without root profiles, origins or receipts. |
| `POST /api/conversations/:id/git/profile` | Send `expectedWorkspace` and `profileId` to choose a personal profile at the bound root. |
| `POST /api/conversations/:id/git/sync` | Send `expectedWorkspace` with the synchronization request. Only the bound root supports synchronization. |
| `GET /api/projects/:id/git` | Read the checkout, approved origins, personal profile selection and recent operation receipts. |
| `POST /api/git-profiles` | Create a personal profile with `label`, `origin`, `username` and optional `token`. Choose an approved origin. |
| `PATCH /api/git-profiles/:id` | Edit your profile. Omit `token` to keep it or supply an empty string to remove it. Changing origins requires an explicit token decision. |
| `DELETE /api/git-profiles/:id` | Remove your profile, credential and associated selections. Finish active operations and resolve uncertain receipts first. |
| `POST /api/projects/:id/git/profile` | Set your selection with `profileId` or send an empty string to clear it. |
| `POST /api/projects/:id/git/sync` | Use `profileId` and an action of `inspect`, `clone`, `fetch`, `pull`, `push` or `reconcile`. Fetch, pull and push require `repository`, `branch` and `expectedHead`. Push also requires `expectedRemoteHead` and `confirm: true`. |

## Recover from a conflict

| Response | Next step |
| --- | --- |
| `WORKSPACE_REQUIRED` or `GIT_SCOPE_READ_ONLY` | Reopen the conversation and check its folder. Use the bound root for synchronization. |
| `GIT_ACCOUNT_CHANGED`, `GIT_CHANGED` or `GIT_CONFIRM` | Read the current checkout and repeat the inspection. Discard the old confirmation. |
| `GIT_DIRTY` | Preserve the edits and commit or resolve them before pulling or pushing. |
| `GIT_PUSH_URL` | Verify the separate destination with the repository owner. Use the authorized publishing workflow. |
| `GIT_DIVERGED` | Integrate the histories explicitly and review the resulting commit before inspecting again. |
