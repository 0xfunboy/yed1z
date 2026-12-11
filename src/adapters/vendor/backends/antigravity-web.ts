import { providerWebReceipt, providerWebSource } from '../../provider-web-search.ts';
import type { WebResearch, WebSource } from '../../../shared/web-research.ts';
import { record, string } from './rpc.ts';

type Frame = Record<string, unknown>;

export interface AntigravityWebDiagnostics extends Record<string, unknown> {
  framesSeen: number;
  matchedCalls: number;
  completed: boolean;
  sourcesCount: number;
  hasToolOutput: boolean;
  rejectedFrames: number;
  seenToolNames: string[];
  seenInputKeys: string[];
}

/** ACP updates may omit unchanged fields. Only the tool's verified identity,
 * input and output share this state; assistant text is never source evidence. */
export class AntigravityWebLookup {
  private readonly query: string;
  private callId?: string;
  private matchedInput = false;
  private completed = false;
  private sources = new Map<string,WebSource>();
  private summary = '';
  private framesSeen = 0;
  private matchedCalls = 0;
  private rejectedFrames = 0;
  private hasToolOutput = false;
  private seenToolNames = new Set<string>();
  private seenInputKeys = new Set<string>();

  constructor(query: string) { this.query = query; }

  private recordStructure(frame: Frame): void {
    this.framesSeen++;
    const label = string(frame.name) || string(frame.kind);
    if (label && this.seenToolNames.size < 16) this.seenToolNames.add(label.slice(0, 64));
    if (frame.rawInput && typeof frame.rawInput === 'object' && !Array.isArray(frame.rawInput)) {
      for (const key of Object.keys(frame.rawInput)) {
        if (this.seenInputKeys.size < 16) this.seenInputKeys.add(key.slice(0, 64));
      }
    }
  }

  private matches(frame: Frame): boolean {
    const id = string(frame.toolCallId);
    if (!id || id.length > 256 || this.callId && this.callId !== id) return false;
    if (frame.kind != null && !['search','fetch','other'].includes(string(frame.kind))) return false;
    // The title is presentation text. A permission requires a machine tool name.
    if (frame.name != null ? frame.name !== 'search_web' : id !== this.callId) return false;
    const input = frame.rawInput;
    if (input != null) {
      if (typeof input !== 'object' || Array.isArray(input)) return false;
      const args = record(input);
      const fields = Object.keys(args);
      if (fields.length === 0 && !this.matchedInput) {
        this.callId = id;
        return true;
      }
      if (fields.length !== 1 || (args.query ?? args.Query) !== this.query) return false;
      this.matchedInput = true;
    }
    this.callId = id;
    return true;
  }

  permits(frame: Frame): boolean {
    this.recordStructure(frame);
    const ok = !this.completed && this.matches(frame) && this.matchedInput;
    if (!ok) this.rejectedFrames++;
    return ok;
  }

  observe(frame: Frame): void {
    this.recordStructure(frame);
    if (!this.callId && frame.name == null && ['search','fetch','other'].includes(string(frame.kind)) &&
        (frame.status == null || frame.status === 'pending')) {
      this.rejectedFrames++;
      throw Object.assign(new Error('La CLI Antigravity non comunica il nome dello strumento prima della ricerca.'), {code:'WEB_SEARCH_UNSUPPORTED'});
    }
    if (!this.matches(frame)) {
      this.rejectedFrames++;
      throw Object.assign(new Error('La chiamata ACP non corrisponde alla ricerca web autorizzata.'), {code:'NATIVE_WEB_TOOL_DENIED'});
    }
    if (!this.matchedInput) return;
    this.matchedCalls++;
    if (frame.status === 'failed') {
      this.completed = false;
      this.summary = '';
      this.sources.clear();
      return;
    }
    if (frame.rawOutput !== undefined || frame.content !== undefined) this.hasToolOutput = true;
    const raw = record(frame.rawOutput);
    const results = raw.results ?? raw.groundingChunks ?? frame.rawOutput;
    if (Array.isArray(results)) for (const row of results.slice(0,20)) {
      const item = record(record(row).web ?? row);
      this.add(item.url ?? item.uri, item.title, item.snippet ?? item.description);
    }
    this.readText(typeof frame.rawOutput === 'string' ? frame.rawOutput : raw.summary);
    if (Array.isArray(frame.content)) for (const block of frame.content.slice(0,20)) {
      if (record(block).type !== 'content') continue;
      const item = record(record(block).content);
      if (item.type === 'resource_link') this.add(item.uri, item.title ?? item.name, item.description);
      else if (item.type === 'text') this.readText(item.text);
    }
    if (frame.status === 'completed') this.completed = true;
  }

  private add(url: unknown, title?: unknown, excerpt?: unknown): void {
    if (this.sources.size >= 8) return;
    const source = providerWebSource(url, title, excerpt);
    if (source && !this.sources.has(source.url)) this.sources.set(source.url, source);
  }

  private readText(value: unknown): void {
    if (typeof value !== 'string') return;
    const text = value.slice(0,8000).trim();
    if (!this.summary && text) this.summary = text.slice(0,1400);
    for (const link of text.matchAll(/\[([^\]\r\n]{1,200})\]\((https?:\/\/[^\s)<>"']+)\)/gu)) this.add(link[2],link[1]);
  }

  diagnostics(): AntigravityWebDiagnostics {
    return {
      framesSeen: this.framesSeen,
      matchedCalls: this.matchedCalls,
      completed: this.completed,
      sourcesCount: this.sources.size,
      hasToolOutput: this.hasToolOutput,
      rejectedFrames: this.rejectedFrames,
      seenToolNames: [...this.seenToolNames],
      seenInputKeys: [...this.seenInputKeys],
    };
  }

  research(answer?: string): WebResearch | undefined {
    if (!this.completed) return;
    if (this.sources.size || this.summary) {
      return {provider:'Antigravity',query:this.query,observedAt:new Date().toISOString(),
        sources:[...this.sources.values()],...(this.summary && {summary:this.summary})};
    }
    const receipt = providerWebReceipt('Antigravity', this.sources.values(), answer ?? '');
    if (!receipt.summary) return;
    return { ...receipt, query: this.query };
  }
}
