/** Fixed Git operations. Credentials travel only in the SSH stdin frame and are
 * removed from durable operation identities; never put this payload in evidence. */
export type RemoteGitOperation =
  | { kind: 'git-inspect'; origins: string[] }
  | { kind: 'git-observe'; origins: string[]; repository: string; branch: string; auth?: string }
  | { kind: 'git-sync'; action: 'clone' | 'fetch' | 'pull' | 'push'; origins: string[]; repository: string; branch: string;
      profileId: string; auth?: string; expectedHead: string; expectedTrackingHead?: string; expectedRemoteHead: string; expected: string };
export const isRemoteGit = (kind: string) => ['git-inspect', 'git-observe', 'git-sync'].includes(kind);
export function gitIntent(operation: RemoteGitOperation): Omit<RemoteGitOperation, 'auth'> {
  const { auth: _secret, ...intent } = operation as RemoteGitOperation & {auth?: string};
  return intent;
}
