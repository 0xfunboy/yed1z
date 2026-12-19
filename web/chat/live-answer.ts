import type { Bootstrap, ChatMessage, Conversation, Run, RunEvent } from '../../src/contracts.ts';

type Frame = { offset: number; delta: string; data: NonNullable<RunEvent['data']> };
type Waiting = { runId: string; projectId: string; frames: Frame[]; size: number; since: number };
type Change = { chatId: string; message: ChatMessage; textOnly: boolean };

/** A checkpoint may cover all or part of an in-flight frame. Never bridge a
 * missing prefix, rewrite a correction or reopen a settled answer. */
function append(message: ChatMessage, frame: Frame, previews: WeakSet<ChatMessage>): 'gap' | 'ignored' | 'text' | 'full' {
  const { offset, delta, data } = frame;
  if (data.discardPreview === true) {
    if (!previews.delete(message)) return 'ignored';
    message.text = '';
    return 'full';
  }
  if (data.committed === true) {
    previews.delete(message);
    message.text = '';
  }
  if (offset > message.text.length) return 'gap';
  const overlap = message.text.length - offset;
  if (overlap >= delta.length || (overlap && message.text.slice(offset) !== delta.slice(0, overlap))) return 'ignored';
  const { routeId, routingNotice } = data;
  const inference = data.inference as ChatMessage['inference'];
  const textOnly = message.status === 'streaming' && !!message.text.trim() && routeId === undefined && !inference && !routingNotice;
  if (data.preview === true) previews.add(message);
  message.text += delta.slice(overlap);
  if (typeof routeId === 'string') message.routeId = routeId;
  if (routingNotice === 'cloud-quota-local' || routingNotice === 'cloud-quota-alternative') {
    message.routingNotice = routingNotice;
    message.reasoningEffort = undefined;
  }
  if (inference && typeof inference.providerLabel === 'string' && typeof inference.modelLabel === 'string' &&
    ['local', 'cloud', 'endpoint'].includes(inference.origin)) message.inference = inference;
  message.status = 'streaming';
  return textOnly ? 'text' : 'full';
}

/** The event stream can outrun the authorized transcript page. Only hold
 * offset-addressed frames in memory, never create a turn from an event. */
export class LiveAnswers {
  private previews = new WeakSet<ChatMessage>();
  private waiting = new Map<string, Waiting>();

  clear(): void { this.waiting.clear(); this.previews = new WeakSet(); }
  forget(chat: Conversation, state?: Bootstrap): void {
    for (const [id, entry] of this.waiting) {
      if (chat.messages.some(message => message.id === id) ||
        state?.runs.some(run => run.id === entry.runId && run.conversationId === chat.id)) this.waiting.delete(id);
    }
  }
  pending(id: string): boolean { return this.waiting.has(id); }
  needsPage(chat: Conversation): boolean {
    return !!this.waiting.size && chat.messages.some(message => this.waiting.has(message.id));
  }

  receive(state: Bootstrap, event: RunEvent): Change | 'refresh' | undefined {
    const data = event.data;
    if (!data || (event.ownerId && event.ownerId !== state.user.id)) return;
    const { messageId, delta, offset } = data;
    if (typeof messageId !== 'string' || typeof delta !== 'string' || (!delta && data.discardPreview !== true) ||
      (offset !== undefined && (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0))) return;
    const { projectId, runId } = event;
    const replace = data.discardPreview === true || data.committed === true;
    if ((replace || data.preview === true) && (!runId || !projectId || offset === undefined || (replace && offset !== 0))) return;
    let pending = this.waiting.get(messageId);
    if (pending && (pending.runId !== runId || pending.projectId !== projectId)) return;
    if (replace) { this.waiting.delete(messageId); pending = undefined; }
    for (const chat of state.conversations) {
      const message = chat.messages.findLast(item => item.id === messageId);
      if (!message) continue;
      if (chat.ownerId !== state.user.id || (projectId && chat.projectId !== projectId)) return;
      if (runId && message.status !== 'streaming') return;
      if (message.role !== 'assistant' || (runId && message.runId !== runId) || (message.status && message.status !== 'streaming')) return;
      const result = append(message, { offset: offset ?? message.text.length, delta, data }, this.previews);
      if (result === 'ignored') return;
      if (result !== 'gap') {
        if (pending) this.drain(message, pending);
        return { chatId: chat.id, message, textOnly: !pending && result === 'text' };
      }
      break;
    }
    if (data.discardPreview === true) return;
    if (offset === undefined || !projectId || !runId) return 'refresh';
    if (!state.projects.some(project => project.id === projectId)) return;
    const entry = pending ?? { runId, projectId, frames: [], size: 0, since: Date.now() };
    if (entry.frames.length >= 1024 || entry.size + delta.length > 256 * 1024) return 'refresh';
    if (!pending && this.waiting.size >= 8) this.waiting.delete(this.waiting.keys().next().value!);
    entry.frames.push({offset, delta, data});
    entry.size += delta.length;
    this.waiting.set(messageId, entry);
    if (!pending) return 'refresh';
  }

  /** Read an early stream only after the POST confirmed this exact turn.
   * Keep the frames for normal reconciliation, including overlap and withdrawal. */
  preview(run: Run): string | undefined {
    if (!run.sourceMessageId || run.mode !== 'chat') return;
    for (const [id, entry] of this.waiting) {
      if (entry.runId !== run.id || entry.projectId !== run.projectId || Date.now()-entry.since>60_000) continue;
      const message:ChatMessage={id,role:'assistant',runId:run.id,text:'',status:'streaming',createdAt:run.createdAt};
      for (const frame of [...entry.frames].sort((a,b)=>a.offset-b.offset)) {
        if (append(message,frame,this.previews)==='gap') break;
      }
      return message.text;
    }
  }

  reconcile(state: Bootstrap): void {
    for (const [id, pending] of this.waiting) {
      if (Date.now() - pending.since > 60_000 || !state.projects.some(project => project.id === pending.projectId)) {
        this.waiting.delete(id);
        continue;
      }
      const run = state.runs.find(item => item.id === pending.runId && item.projectId === pending.projectId && item.ownerId === state.user.id);
      const chat = state.conversations.find(item => item.id === run?.conversationId && item.ownerId === state.user.id && item.projectId === pending.projectId);
      const message = chat?.messages.findLast(item => item.id === id);
      if (message?.runId === pending.runId && message.status === 'streaming' && message.role === 'assistant') this.drain(message, pending);
      else if (message || (run && !chat)) this.waiting.delete(id);
    }
  }

  private drain(message: ChatMessage, pending: Waiting): void {
    pending.frames.sort((a, b) => a.offset - b.offset);
    pending.frames = pending.frames.filter(frame => append(message, frame, this.previews) === 'gap');
    pending.size = pending.frames.reduce((size, frame) => size + frame.delta.length, 0);
    if (!pending.frames.length) this.waiting.delete(message.id);
  }
}
