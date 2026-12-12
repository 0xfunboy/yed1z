import type { AgentTask, Run } from '../../src/contracts.ts';
import type { TaskMessage, TaskMessagePage } from '../../src/team-contracts.ts';
import type { ClientApi } from '../api.ts';
import type { ViewControls } from '../ui/controls.ts';
import { renderMarkdown } from '../markdown.ts';

export function createTaskMailbox(options: {
  ui: ViewControls; api: ClientApi; run: Run; task: AgentTask; userId: string;
  canSend(): boolean; current(): boolean; revision?(): {expectedUpdatedAt?: string};
}) {
  const { ui, api, run, task } = options, en = ui.document.documentElement.lang === 'en';
  const root = ui.el('section', 'task-mailbox');
  const description = ui.el('p', 'fine-print', en ? 'Recorded messages and delivery acknowledgements. Instructions remain subject to the current task scope.' : 'Messaggi registrati e conferme di lettura. Le istruzioni restano entro l’ambito autorizzato dell’attività.');
  const list = ui.el('div', 'task-message-list'); list.setAttribute('aria-label', en ? 'Task discussion' : 'Discussione attività');
  const status = ui.el('p', 'fine-print'); status.setAttribute('role', 'status');
  const textarea = ui.el('textarea'); textarea.rows = 3; textarea.maxLength = 6000;
  textarea.setAttribute('aria-label', en ? 'Message to this task' : 'Messaggio a questa attività'); textarea.placeholder = en ? 'Add an instruction or clarification…' : 'Aggiungi un’istruzione o un chiarimento…';
  const form = ui.el('form', 'task-message-form');
  const send = ui.el('button', 'button small primary full', en ? 'Send message' : 'Invia messaggio'); send.type = 'submit';
  const refreshButton = ui.button(en ? 'Refresh discussion' : 'Aggiorna discussione', () => refresh(true), { className: 'button small subtle full', icon: 'refresh' });
  const more = ui.button(en ? 'Load earlier messages' : 'Carica altri messaggi', () => refresh(true, true), { className: 'button small subtle full' }); more.hidden = true;
  form.append(textarea, send); root.append(description, refreshButton, list, more, status, form);
  let messages: TaskMessage[] = [], nextCursor: string | undefined, loading = false, lastLoaded = 0, serial = 0, sending = false;
  let pending: { text: string; id: string } | undefined;
  const endpoint = `/api/runs/${encodeURIComponent(run.id)}/tasks/${encodeURIComponent(task.id)}/messages`;
  function render(): void {
    const scrollTop = list.scrollTop, nearBottom = list.scrollHeight - list.clientHeight - scrollTop < 30;
    list.replaceChildren();
    for (const message of messages.toSorted((a,b) => a.sequence-b.sequence)) {
      const row = ui.el('article', 'task-message'); row.dataset.messageId = message.id;
      const sender = message.senderTaskId ? run.tasks.find(task => task.id === message.senderTaskId)?.label ?? message.senderTaskId : message.senderUserId === options.userId ? (en ? 'You' : 'Tu') : `${en ? 'User' : 'Utente'} ${message.senderUserId}`;
      const meta = ui.el('div', 'task-message-meta'); meta.append(ui.el('strong', '', sender), ui.el('time', '', ui.dateTime(message.createdAt)));
      row.append(meta, renderMarkdown(ui.document, message.text), ui.el('small', 'fine-print', message.acknowledgedAt ? (en ? 'Read by the task' : 'Letto dall’attività') : (en ? 'Recorded · waiting to be read' : 'Registrato · in attesa di lettura')));
      if (message.evidenceIds.length) row.append(ui.el('p', 'fine-print', `${en ? 'Evidence references' : 'Riferimenti alle prove'}: ${message.evidenceIds.join(', ')}`));
      list.append(row);
    }
    if (!messages.length && !loading) list.append(ui.el('p', 'fine-print', en ? 'No messages recorded.' : 'Nessun messaggio registrato.'));
    if (nearBottom) list.scrollTop = list.scrollHeight; else list.scrollTop = scrollTop;
    more.hidden = !nextCursor; more.disabled = loading;
    textarea.disabled = !options.canSend() || sending; send.disabled = !options.canSend() || sending;
    form.hidden = !options.canSend();
  }
  async function refresh(force = false, append = false): Promise<void> {
    if (!options.current() || loading || (!force && Date.now()-lastLoaded < 2000)) { render(); return; }
    loading = true; const attempt = ++serial; status.textContent = en ? 'Loading discussion…' : 'Caricamento discussione…';
    try {
      const page = await api.request<TaskMessagePage>('GET', endpoint + (append && nextCursor ? '?cursor=' + encodeURIComponent(nextCursor) : ''));
      if (!options.current() || attempt !== serial) return;
      messages = [...new Map([...messages, ...page.items].map(message => [message.id,message])).values()]; nextCursor = page.nextCursor;
      lastLoaded = Date.now(); status.textContent = '';
    } catch (error) { if (options.current()) status.textContent = error instanceof Error ? error.message : String(error); }
    finally { loading = false; if (options.current()) render(); }
  }
  form.addEventListener('submit', event => {
    event.preventDefault(); const text = textarea.value.trim();
    if (!text || sending || !options.current() || !options.canSend()) return;
    pending = pending?.text === text ? pending : { text, id: ui.document.defaultView!.crypto.randomUUID() };
    sending = true; render();
    void api.request('POST', endpoint, { text, idempotencyKey: pending.id, ...options.revision?.() }).then(async () => {
      if (!options.current()) return;
      if (textarea.value.trim() === text) textarea.value = ''; pending = undefined;
      status.textContent = en ? 'Message recorded.' : 'Messaggio registrato.'; await refresh(true);
    }).catch(error => { if (options.current()) status.textContent = error instanceof Error ? error.message : String(error); }).finally(() => { sending = false; if (options.current()) render(); });
  });
  render(); return { element: root, refresh };
}
