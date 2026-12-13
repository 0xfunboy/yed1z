import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mountApp } from '../../web/app.ts';
import type { ClientApi } from '../../web/api.ts';
import type { Bootstrap, RunEvent, Run, Conversation, ConversationDeliveries, ModelRoute, Artifact } from '../../src/contracts.ts';

export const { JSDOM } = createRequire(import.meta.url)('jsdom');
export const now = new Date().toISOString();

export function recordDetails(root: HTMLElement, record: Element) {
  const info = record.closest('.record-row')?.querySelector<HTMLButtonElement>('.record-info-button[aria-haspopup="dialog"]');
  assert.ok(info, 'The record has a separate details button');
  info.click();
  const dialog = root.querySelector<HTMLDialogElement>('.record-details-dialog[open]');
  assert.ok(dialog, 'The record details dialog opens');
  const fields = Object.fromEntries(Array.from(dialog.querySelectorAll('dt'), term => [term.textContent, term.nextElementSibling?.textContent?.trim()]));
  dialog.close();
  return fields;
}

export function fixture(): Bootstrap {
  const models: ModelRoute[] = [
    { id: 'qwen', providerId: 'cluster', accountId: 'local', label: 'Qwen · Dual Strix', model: 'qwen-coder', nodeIds: ['strix01', 'strix02'], resourceGroupIds: ['dual'], contextWindow: 32768, capabilities: ['chat', 'tools'], enabled: true },
    { id: 'remote', providerId: 'gemrouter', accountId: 'work', label: 'Gemini · GemRouter', model: 'gemini-test', nodeIds: [], resourceGroupIds: [], contextWindow: 100000, capabilities: ['chat', 'tools'], enabled: true },
  ];
  const conversation: Conversation = { id: 'c1', projectId: 'p1', ownerId: 'u1', title: 'Portale distribuito', routeId: 'qwen', createdAt: now, updatedAt: now, messages: [{ id: 'm1', role: 'user', text: 'Questo è il contesto da mantenere.', createdAt: now }, { id: 'm2', role: 'assistant', text: 'Pronto. <img src=x onerror=alert(1)>', createdAt: now, routeId: 'qwen', metrics: { inputTokens: 0, outputTokens: 15, decodeTokensPerSecond: 22.3, ttftMs: 432, source: 'fixture' } }] };
  return {
    version: '0.3.0', user: { id: 'u1', name: 'Funboy', role: 'admin', createdAt: now }, demo: true,
    projects: [{ id: 'p1', ownerId: 'u1', memberIds: [], name: 'yed1z', description: 'Il portale distribuito', routes: { primary: 'qwen', reviewer: 'remote' }, targetId: 'coordinator', workspace: 'project', verifyRecipeIds: ['test'], deploymentRecipeId: 'deploy', createdAt: now, updatedAt: now }],
    conversations: [conversation],
    providers: [{ id: 'cluster', ownerId: 'u1', label: 'Dual Strix', kind: 'openai-compatible', baseUrl: 'http://cluster.test/v1', nodeIds: ['strix01', 'strix02'], resourceGroupIds: ['dual'], enabled: true, createdAt: now, tag: 'cluster' }, { id: 'gemrouter', ownerId: 'u1', label: 'GemRouter', kind: 'openai-compatible', baseUrl: 'http://gemrouter.test/v1', nodeIds: [], resourceGroupIds: [], enabled: true, createdAt: now, tag: 'gemrouter' }],
    accounts: [{ id: 'local', providerId: 'cluster', ownerId: 'u1', label: 'Cluster condiviso', shared: true, status: 'ready', hasSecret: false }, { id: 'work', providerId: 'gemrouter', ownerId: 'u1', label: 'Lavoro', shared: false, status: 'ready', hasSecret: true, quota: { source: 'provider', observedAt: now, remainingRequests: 0 } }], models,
    nodes: [{ id: 'strix01', label: '01-EVO-X3', kind: 'strix', host: '01-evo-x3', capabilities: ['inferenza', 'coordinator'] }, { id: 'strix02', label: '02-EVO-X3', kind: 'strix', host: '02-evo-x3-tb', capabilities: ['inferenza'] }, { id: 'cuda', label: 'RTX 3090', kind: 'cuda', host: '192.168.178.47', capabilities: ['cuda'] }],
    links: [{ id: 'tb', from: 'strix01', to: 'strix02', label: 'Thunderbolt', address: '02-evo-x3-tb', status: 'configured' }], resourceGroups: [{ id: 'dual', label: 'Dual Strix · modello distribuito', nodeIds: ['strix01', 'strix02'], capacity: 1 }], resourceUsage: { dual: 0 },
    telemetry: [{ nodeId: 'strix01', status: 'online', observedAt: now, quality: 'measured', gpuPercent: 0, gpuTempC: 45, gpuPowerW: 12, cpuPercent: 5, ramUsedBytes: 1024 ** 3 * 40, ramTotalBytes: 1024 ** 3 * 128 }, { nodeId: 'strix02', status: 'unknown', quality: 'unknown' }, { nodeId: 'cuda', status: 'offline', observedAt: now, quality: 'unknown', error: 'Nodo non raggiungibile.' }],
    runs: [], approvals: [], artifacts: [{ id: 'doc1', projectId: 'p1', ownerId: 'u1', name: 'Metodo.md', mime: 'text/markdown', bytes: 50, sha256: 'a'.repeat(64), createdAt: now, kind: 'attachment', attachmentScope: 'project' }],
    memories: [{ id: 'mem1', projectId: 'p1', ownerId: 'u1', scope: 'private', kind: 'method', title: 'Metodo di release', content: 'Prima esegui i test. <script>evil()</script>', status: 'candidate', revision: 1, sourceIds: ['doc1'], createdAt: now, updatedAt: now }], evidence: [],
    targets: [{ id: 'coordinator', label: 'Coordinator · workspace', nodeId: 'strix01', kind: 'local', commands: [{ id: 'test', label: 'Test del progetto' }], deployments: [{ id: 'deploy', label: 'Deploy staging' }] }],
  };
}

export function runFixture(status: Run['status'] = 'executing'): Run {
  return { id: 'r1', projectId: 'p1', conversationId: 'c1', ownerId: 'u1', goal: 'Costruisci e verifica il portale', mode: 'mission', status, phase: status, routeId: 'qwen', tasks: [{ id: 't1', runId: 'r1', label: 'Analizza i requisiti', role: 'researcher', instruction: 'Analizza', dependencies: [], routeId: 'qwen', status: 'succeeded', attempt: 1, output: 'Analisi completata.', evidenceIds: [] }, { id: 't2', runId: 'r1', label: 'Implementa il backend', role: 'coder', instruction: 'Implementa', dependencies: ['t1'], routeId: 'qwen', status: 'queued', attempt: 0, evidenceIds: [], context: { budgetTokens: 4000, estimatedTokens: 500, reservedOutputTokens: 1000, estimator: 'fixture', truncated: false, sources: [{ id: 'mem1', kind: 'memory', title: 'Metodo di lavoro', estimatedTokens: 50, included: true, reason: 'Approvato e pertinente' }] } }], iteration: 1, maxIterations: 3, maxParallel: 2, budget: { callsUsed: 1, maxModelCalls: 20, outputTokensUsed: 100, maxOutputTokens: 10000 }, permissions: { write: false, commands: false, deploy: false }, createdAt: now, updatedAt: now };
}

export class FixtureApi implements ClientApi {
  native = false;
  state = fixture();
  calls: Array<{ method: string; path: string; body?: any }> = [];
  listener?: (event: RunEvent) => void;
  connectionListener?: (connected: boolean) => void;
  selection?: (selection: { name: string; content: string }) => void;
  fault?: (method: string, path: string, body: any) => Error | undefined;
  configureCount = 0;
  saved?: { name: string; content: string };
  connectionGate?: Promise<void>;
  detectionGate?: Promise<void>;
  journal: RunEvent[] = [];
  deliveries = new Map<string, ConversationDeliveries | Promise<ConversationDeliveries>>();
  downloads: Array<[string, string]> = [];
  async downloadFile(path: string, name: string): Promise<void> { this.downloads.push([path, name]); }
  async request<T>(method: string, path: string, body?: any): Promise<T> {
    this.calls.push({ method, path, body });
    const fault = this.fault?.(method, path, body); if (fault) throw fault;
    if (path === '/api/bootstrap') return structuredClone(this.state) as T;
    if (path === '/api/login' && method === 'POST') return { ok: true, user: this.state.user } as T;
    const threadPath = /^\/api\/conversations\/([^/]+)$/.exec(path);
    if (threadPath && (method==='DELETE' || method==='PATCH')) {
      const c = this.state.conversations.find(item=>item.id===threadPath[1])!;
      if (method==='PATCH') { c.title=body.title;return structuredClone(c) as T; }
      this.state.conversations=this.state.conversations.filter(item=>item!==c);return {ok:true} as T;
    }
    const deliveries = /^\/api\/conversations\/([^/]+)\/deliveries$/.exec(path);
    if (deliveries && method === 'GET') return (await this.deliveries.get(deliveries[1]!) ?? {conversationId: deliveries[1], revision:'0'.repeat(64), files:[], unavailableCount:0}) as T;
    if (path === '/api/me/appearance' && method === 'PATCH') {
      this.state.user.appearance = { ...this.state.user.appearance, ...body };
      return structuredClone(this.state.user.appearance) as T;
    }
    if (path === '/api/accounts/local/delegates' && method === 'GET') return { eligible: [{ id: 'u2', name: 'Cooper', role: 'operator' }, { id: 'u3', name: 'Alex', role: 'member' }], userIds: ['u2'], shared: true } as T;
    if (path === '/api/accounts/local/delegates' && method === 'PUT') return body as T;
    if (path === '/api/usage') return { gateway: [{ account: 'local', route: 'qwen', requests: 2, measuredRequests: 1, inputTokens: 0, outputTokens: 15 }], conversationTurns: [{ account: 'work', route: 'remote', requests: 1, measuredRequests: 0, inputTokens: null, outputTokens: null }], missionCalls: [{ account: 'local', route: 'qwen', requests: 3, measuredRequests: 2, inputTokens: 12, outputTokens: 8 }], legacy: [] } as T;
    if (path === '/api/login' || path === '/api/logout') return { ok: true } as T;
    if (path === '/api/conversations' && method === 'POST') { const conversation = { ...this.state.conversations[0]!, id: 'c2', messages: [], projectId: body.projectId, routeId: body.routeId }; this.state.conversations.push(conversation); return structuredClone(conversation) as T; }
    if (path === '/api/conversations/c1/branch' && method === 'POST') {
      const original = this.state.conversations[0]!;
      const conversation: Conversation = { ...original, id: 'branch-1', title: body.title || 'Variante', messages: original.messages.slice(0, original.messages.findIndex(message => message.id === body.messageId) + 1), branch: { conversationId: original.id, messageId: body.messageId, createdAt: now } };
      this.state.conversations.push(conversation);
      return structuredClone(conversation) as T;
    }
    if (method === 'GET' && /\/api\/runs\/[^/]+\/events\?after=/.test(path)) return { events: this.journal, nextCursor: null } as T;
    if (/\/messages$/.test(path)) { const run = runFixture('planning'); this.state.runs.push(run); return structuredClone(run) as T; }
    if (path === '/api/projects/p1/knowledge/search') {
      const memory = this.state.memories[0]!;
      return { results: [{ id: 'p-sample', title: memory.title, text: memory.content, kind: 'memory', score: 0.7, method: 'lexical', citation: { sourceId: memory.id, passageId: 'p-sample', revision: 1, sourceHash: 'a'.repeat(64), excerptHash: 'b'.repeat(64), start: 0, end: 35, scope: 'private' } }], report: { mode: 'lexical', scannedPassages: 1, scannedSources: 1, usedChars: 35, maxChars: 18000, truncated: false, embeddingStatus: 'disabled' } } as T;
    }
    if (path.startsWith('/api/projects/p1/knowledge/sources/mem1?')) return { source: this.state.memories[0], content: 'Estratto verificabile della revisione.' } as T;
    if (path === '/api/memories/mem1' && method === 'PATCH') { Object.assign(this.state.memories[0]!, body); return structuredClone(this.state.memories[0]) as T; }
    if (path === '/api/tasks/t2/route') { this.state.runs[0]!.tasks[1]!.routeId = body.routeId; return structuredClone(this.state.runs[0]) as T; }
    if (path === '/api/tasks/t2/pause') { Object.assign(this.state.runs[0]!.tasks[1]!, { status: 'blocked', control: 'paused' }); return structuredClone(this.state.runs[0]) as T; }
    if (path === '/api/tasks/t2/resume') { Object.assign(this.state.runs[0]!.tasks[1]!, { status: 'queued', control: undefined }); return structuredClone(this.state.runs[0]) as T; }
    if (path === '/api/artifacts' && method === 'POST') {
      const artifact: Artifact = { id: 'doc2', projectId: body.projectId, ownerId: 'u1', name: body.name, mime: 'text/plain',
        bytes: body.content.length, sha256: 'b'.repeat(64), createdAt: now, kind: 'attachment',
        attachmentScope: body.conversationId ? 'chat' : body.attachmentScope, conversationId: body.conversationId };
      this.state.artifacts.push(artifact);
      return structuredClone(artifact) as T;
    }
    if (path === '/api/artifacts/doc1') return { ...this.state.artifacts[0], content: '# Metodo\nUsare le verifiche.' } as T;
    if (path === '/api/connections') {
      await this.connectionGate;
      const provider = { ...this.state.providers[0], id: body.providerId ?? 'provider-new', kind: body.preset === 'codex' ? 'codex' : body.preset === 'antigravity' ? 'antigravity' : 'openai-compatible', label: body.label || 'Collegamento' };
      const account = { ...this.state.accounts[0], id: body.accountId ?? 'account-new', providerId: provider.id, label: body.accountLabel || 'Principale' };
      return { provider, account, models: body.preset === 'codex' ? [] : [this.state.models[0]], status: body.preset === 'codex' ? 'login-required' : 'ready', message: 'Connessione verificata', warnings: [], reused: { provider: false, account: false }, ...(body.preset === 'codex' ? { nextAction: { kind: 'login', label: 'Accedi', accountId: account.id } } : {}) } as T;
    }
    if (path === '/api/connections/detect') { await this.detectionGate; return { candidates: [{ preset: 'ollama', label: 'Ollama rilevato', baseUrl: 'http://127.0.0.1:11434', modelCount: 2, status: 'available', message: 'Rilevato' }], scope: 'Indirizzi del coordinator' } as T; }
    if (path === '/api/providers') { const provider = { ...body, id: 'provider-new', ownerId: 'u1', enabled: true, createdAt: now }; this.state.providers.push(provider); return provider as T; }
    if (path === '/api/accounts') { const account = { ...body, id: 'account-new', ownerId: 'u1', status: 'unknown', hasSecret: false }; this.state.accounts.push(account); return account as T; }
    if (path.endsWith('/discover')) return { models: [this.state.models[0]], account: this.state.accounts[0] } as T;
    if (path === '/api/projects') { const project = { ...this.state.projects[0], ...body, id: 'p2' }; this.state.projects.push(project); return project as T; }
    if (path === '/api/projects/p1') { Object.assign(this.state.projects[0]!, body); return structuredClone(this.state.projects[0]) as T; }
    if (path === '/api/users' && method === 'GET') return { users: [this.state.user] } as T;
    if (path === '/api/users' && method === 'POST') return { user: { id: 'u2', name: body.name, role: body.role }, token: 'only-once-fixture-key' } as T;
    if (path.startsWith('/api/runs/')) return structuredClone(this.state.runs[0] ?? runFixture()) as T;
    return { ok: true } as T;
  }
  subscribe(listener: (event: RunEvent) => void, onState?: (connected: boolean) => void): () => void { this.listener = listener; this.connectionListener = onState; onState?.(true); return () => { this.listener = undefined; this.connectionListener = undefined; }; }
  configure(): void { this.configureCount++; }
  onSelection(handler: (selection: { name: string; content: string }) => void): () => void { this.selection = handler; return () => { this.selection = undefined; }; }
  async saveFile(name: string, content: string): Promise<void> { this.saved = { name, content }; }
  emit(event: Partial<RunEvent>): void { this.listener?.({ id: 0, ownerId: 'u1', createdAt: now, type: 'state.changed', ...event }); }
}

export async function setup(t: any, api = new FixtureApi(), prepare?: (window: Window) => void, hash = '#view=control') {
  const dom = new JSDOM('<!doctype html><html lang="it"><body><div id="root"></div></body></html>', { url: 'https://portal.test' + hash, pretendToBeVisual: true });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new dom.window.Event('close')); };
  prepare?.(dom.window);
  const root = dom.window.document.getElementById('root')!;
  const app = mountApp(root, api); await app.ready;
  t.after(() => { app.dispose(); dom.window.close(); });
  const find = (selector: string) => root.querySelector<HTMLButtonElement>(selector);
  const settings = () => { if (!find('#settings-general') || find('#page-view')!.hidden) find('#app-settings')!.click(); };
  const click = (selector: string) => {
    selector = selector.replace(/^\[data-view=([a-z]+)\]$/u, '[data-view="$1"]');
    if (selector === '[data-view="control"]') selector = '#wb-activitybar [data-activity="conversations"]';
    if (selector === '[data-view="settings"]') selector = '#app-settings';
    if (selector === '#mission-settings' && !find(selector)) find('#chat-options')!.click();
    if (selector === '#appearance-settings') settings();
    if (selector === '#quick-connect' && !find(selector)) {
      settings(); find('[data-view="connections"]')!.click();
    }
    if (/^\[data-view="(?:settings|models|connections|infrastructure|servers|manual)"\]$/u.test(selector) && !find(selector)) settings();
    const item = find(selector);
    assert.ok(item, selector);
    const details = item.closest<HTMLDetailsElement>('#folder-options, #wb-profile-menu, .settings-group');
    if (details) details.open = true;
    item.click();
  };
  const setLanguage = (language: 'it' | 'en') => {
    const wasOnSettings = !!find('#settings-general') && !find('#page-view')!.hidden;
    settings();
    const field = root.querySelector<HTMLSelectElement>('#settings-language')!;
    field.value = language;
    field.dispatchEvent(new dom.window.Event('change'));
    if (!wasOnSettings) find('#view-back')!.click();
  };
  const buttonText = (text: string, within: ParentNode = root) => { const button = Array.from(within.querySelectorAll('button')).find(item => item.textContent?.trim() === text) as HTMLButtonElement | undefined; assert.ok(button, `Button: ${text}`); return button; };
  const flush = async () => { await new Promise(resolve => setTimeout(resolve, 10)); await app.ready; };
  return { dom, root, app, api, click, buttonText, flush, setLanguage };
}
