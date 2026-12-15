import * as vscode from 'vscode';
import { validGitLogin } from '../../src/shared/git-identity.ts';
import { createHash } from 'node:crypto';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');

/** Project a VS Code session to a GitHub handle only. Never serialize the session. */
export async function editorGitHubIdentity(input: unknown, endpoint: string, storage: vscode.Memento, signal: AbortSignal) {
  const {source, expectedUserId, auto} = (input ?? {}) as Record<string, unknown>;
  if (source !== 'vscode' || typeof expectedUserId !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(expectedUserId) ||
      typeof auto !== 'boolean' || !vscode.workspace.isTrusted)
    throw new Error('Verifica la sessione e apri una finestra attendibile di VS Code.');
  const owner = digest(JSON.stringify([endpoint, expectedUserId]));
  const ownerKey = (id: string) => 'yed1z.github.owner.' + digest(id);
  try {
    const accounts = await vscode.authentication.getAccounts('github');
    let account = accounts[0];
    if (auto) {
      // Even if other extensions have access, an ungranted session stays private.
      if (accounts.length !== 1 || storage.get(ownerKey(account.id), owner) !== owner) return;
    } else if (accounts.length > 1) {
      const selected = await vscode.window.showQuickPick(accounts.map(item => ({label: item.label, item})), {
        title: 'YED1Z · GitHub', placeHolder: 'Scegli un account GitHub per le tue chat private'
      });
      if (!selected) return;
      account = selected.item;
    }
    signal.throwIfAborted();
    const session = await vscode.authentication.getSession('github', ['read:user'],
      auto ? {silent: true, account} : {createIfNone: true, account});
    if (!session || (account && session.account.id !== account.id)) return;
    const login = session.account.label;
    if (!validGitLogin(login)) throw new Error();
    signal.throwIfAborted();
    if (!vscode.workspace.isTrusted) return;
    // A user switch at the gateway requires a deliberate choice on the new profile.
    await storage.update(ownerKey(session.account.id), owner);
    return {source, expectedUserId, auto, login};
  } catch {
    if (auto) return;
    throw new Error('Accesso GitHub non completato. Verifica gli account di VS Code.');
  }
}
