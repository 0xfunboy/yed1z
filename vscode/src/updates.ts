import type * as vscode from 'vscode';
import { checkForUpdate } from './vsix-update.ts';

type Editor = typeof vscode;
type Context = vscode.ExtensionContext;

function supported(code: Editor, context: Context) {
  return context.extensionMode === code.ExtensionMode.Production && code.env.uiKind === code.UIKind.Desktop &&
    context.extension.id === 'funboy.haloforge' && context.extension.packageJSON.__metadata?.source !== 'gallery' &&
    (!code.env.remoteName || context.extension.extensionKind === code.ExtensionKind.Workspace) &&
    ['file', 'vscode-remote', 'vscode-userdata'].includes(context.globalStorageUri.scheme) && code.workspace.isTrusted;
}

export function automaticUpdates(code: Editor) {
  const personal = code.workspace.getConfiguration('yed1z').inspect('autoUpdate')?.globalValue;
  const extensions = code.workspace.getConfiguration('extensions');
  const mode = extensions.get('autoUpdate');
  return (personal === undefined || personal === true) && extensions.get('autoCheckUpdates') !== false &&
    (mode === true || mode === 'on' || mode === 'onlyEnabledExtensions');
}

export function registerUpdates(code: Editor, context: Context) {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const permitted = (manual: boolean) => !stop.signal.aborted && supported(code, context) && (manual || automaticUpdates(code));
  async function run(manual: boolean) {
    if (!permitted(manual)) {
      if (manual) void code.window.showWarningMessage('Apri il VSIX di YED1Z in una finestra attendibile di VS Code sul computer o sul server da aggiornare.');
      return;
    }
    const result = await checkForUpdate({
      folder: context.extensionPath,
      storage: context.globalStorageUri.fsPath,
      version: context.extension.packageJSON.version,
      signal: stop.signal,
      permitted: () => permitted(manual),
      install: file => code.commands.executeCommand('workbench.extensions.installExtension', code.Uri.file(file)),
    }, manual).catch(() => 'error' as const);
    if (!permitted(manual)) return;
    if (result === 'installed') {
      const reload = 'Ricarica finestra';
      const choice = await code.window.showInformationMessage(
        'YED1Z aggiornato. Ricarica la finestra quando hai finito di lavorare per attivare la nuova versione.', reload);
      if (choice === reload && !stop.signal.aborted) await code.commands.executeCommand('workbench.action.reloadWindow');
    } else if (result === 'failed') {
      void code.window.showWarningMessage('VS Code non ha confermato l’installazione. Riavvia l’editor e riprova con «YED1Z: Cerca e installa aggiornamenti».');
    } else if (manual) {
      if (result === 'current') void code.window.showInformationMessage('YED1Z è aggiornato.');
      else if (result === 'busy') void code.window.showInformationMessage('Un’altra finestra sta già verificando gli aggiornamenti di YED1Z.');
      else if (result === 'unavailable') void code.window.showInformationMessage('Nessuna versione più recente confermata in produzione. Riprova più tardi.');
      else void code.window.showWarningMessage('Aggiornamento YED1Z sospeso. Controlla l’accesso a GitHub e portal.example.invalid, poi riprova.');
    }
  }

  // Never wait for GitHub or for an installation on the webview activation path.
  function schedule(delay = 15_000) {
    clearTimeout(timer);
    if (!permitted(false)) return;
    timer = setTimeout(() => {
      schedule(4 * 3600_000);
      void run(false).catch(() => undefined);
    }, delay);
    timer.unref();
  }
  context.subscriptions.push(
    code.commands.registerCommand('yed1z.update', () => run(true)),
    code.workspace.onDidGrantWorkspaceTrust(() => schedule()),
    code.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('yed1z.autoUpdate') || event.affectsConfiguration('extensions.autoUpdate') ||
          event.affectsConfiguration('extensions.autoCheckUpdates')) schedule();
    }),
    { dispose() { stop.abort(); clearTimeout(timer); } },
  );
  schedule();
}
