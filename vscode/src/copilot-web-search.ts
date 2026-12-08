import * as vscode from 'vscode';
import { explicitWebSearchQuery, formatWebToolResult, type WebResearch } from '../../src/shared/web-research.ts';
import { boundedJson, type GatewayClient } from './client.ts';

export const copilotWebSearchName = 'yed1z_web_search';

export function copilotWebSearch(client: () => Promise<GatewayClient>): vscode.LanguageModelTool<{ query?: unknown }> {
  return {
    prepareInvocation: () => ({ invocationMessage: 'Ricerca web con YED1Z' }),
    async invoke(options, token) {
      const query = explicitWebSearchQuery(options.input?.query);
      if (!query) throw new Error('Inserisci una query di ricerca web valida.');
      if (!vscode.workspace.isTrusted) throw new Error('Rendi attendibile il workspace per usare la ricerca web YED1Z.');
      if (token.isCancellationRequested) throw new vscode.CancellationError();
      const { endpoint } = await client();
      const confirm = 'Cerca';
      // The VS Code tool policy can auto-approve calls. Confirm the exact
      // model-supplied query here before forwarding it outside the editor.
      const approved = await vscode.window.showInformationMessage('Cercare sul web con YED1Z?', {
        modal: true,
        detail: `Gateway ${endpoint} · la query può essere inoltrata al motore di ricerca configurato.\n\n${query}`,
      }, confirm);
      if (approved !== confirm || token.isCancellationRequested) throw new vscode.CancellationError();
      const gateway = await client();
      if (gateway.endpoint !== endpoint) throw new Error('Il gateway è cambiato durante la conferma. Riprova.');
      if (token.isCancellationRequested) throw new vscode.CancellationError();
      const abort = new AbortController();
      const listener = token.onCancellationRequested(() => abort.abort());
      try {
        const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(17_000)]);
        const response = await gateway.request('POST', '/api/web/search', { query }, signal);
        if (!response.ok) {
          await response.body?.cancel();
          throw new Error(response.status === 401 || response.status === 403 ? 'Apri YED1Z: Collega il gateway e usa una chiave abilitata alla chat.'
            : response.status === 404 ? 'La ricerca non è disponibile o non ha trovato fonti pertinenti.'
              : response.status === 429 ? 'Attendi prima di avviare un’altra ricerca web.'
                : 'Il gateway YED1Z non ha completato la ricerca web.');
        }
        const research = await boundedJson(response) as WebResearch | null;
        if (research?.query !== query || !Array.isArray(research.sources) || !research.sources.length)
          throw new Error('Il gateway YED1Z non ha restituito fonti per questa query.');
        return new vscode.LanguageModelToolResult([new vscode.LanguageModelTextPart(formatWebToolResult(research))]);
      } finally {
        listener.dispose();
      }
    },
  };
}
