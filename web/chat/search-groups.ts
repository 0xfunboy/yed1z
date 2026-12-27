import type { Evidence, Run } from '../../src/contracts.ts';
import type { WebResearch } from '../../src/shared/web-research.ts';

interface SearchGroup {
  key: string;
  research: WebResearch;
}

/** Only use the coordinator's structured, successful observations. Tool output and
 * provider Markdown cannot supply receipt identities or add observed sources. */
function observation(proof: Evidence, run: Run): WebResearch | undefined {
  if (proof.runId !== run.id || proof.projectId !== run.projectId || !proof.ok || proof.kind !== 'tool' ||
      !['Ricerca sul web', 'search_web', 'open_web_source'].includes(proof.title)) return;
  const research = proof.details?.webResearch as WebResearch | undefined;
  if (!research || typeof research.provider !== 'string' || typeof research.observedAt !== 'string' ||
      !Number.isFinite(Date.parse(research.observedAt)) ||
      (research.query !== undefined && typeof research.query !== 'string') ||
      (research.summary !== undefined && typeof research.summary !== 'string') ||
      !Array.isArray(research.sources) || !research.sources.every(source => typeof source?.url === 'string' &&
        typeof source.title === 'string' && typeof source.excerpt === 'string')) return;
  return research;
}

/** Each lookup can have a coordinator receipt, a search_web receipt pointing to
 * it, and later page reads. Follow their IDs, never query text or source URLs.
 * Separate lookups with identical public keywords remain separate. */
export function searchGroups(current: WebResearch | undefined, run?: Run, evidence: readonly Evidence[] = []): SearchGroup[] {
  const single = current ? [{key:current.evidenceId ?? 'saved', research:current}] : [];
  if (!run || !evidence.length || (current ? !current.evidenceId : !run.webQuery)) return single;
  const records = new Map<string, {research: WebResearch; parent?: string; at: string}>();
  for (const proof of evidence) {
    const research = observation(proof,run);
    if (!research) continue;
    const parent = proof.title === 'open_web_source' ? proof.details?.searchEvidenceId ?? proof.details?.sourceEvidenceId
      : proof.title === 'search_web' ? research.evidenceId : undefined;
    records.set(proof.id,{research,parent:typeof parent === 'string' ? parent : undefined,at:proof.createdAt});
  }
  if (!records.size) return single;
  if (current?.evidenceId && !records.has(current.evidenceId)) {
    records.set(current.evidenceId, {research:current,at:current.observedAt});
  }
  const groups = new Map<string, SearchGroup>();
  for (const [id, record] of [...records].sort((a,b) => a[1].at.localeCompare(b[1].at))) {
    const seen = new Set<string>();
    let key = id, root = record;
    while (root.parent && !seen.has(root.parent)) {
      seen.add(key);
      const parent = records.get(root.parent);
      if (parent && (parent.research.query !== record.research.query || parent.research.provider !== record.research.provider)) break;
      key = root.parent;
      if (!parent) break;
      root = parent;
    }
    // Reads can finish after a subsequent search. Keep the original search
    // time and order, while displaying the most recent snapshot of its pages.
    const research = {...record.research, observedAt:root.research.observedAt};
    groups.set(key,{key,research});
  }
  return [...groups.values()].sort((a,b) => a.research.observedAt.localeCompare(b.research.observedAt));
}
