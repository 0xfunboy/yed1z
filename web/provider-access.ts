import type { Account, Provider } from '../src/contracts.ts';

/** Display server-attested restrictions. This UI cannot grant a provider plan. */
export function providerAccessNotice(doc: Document, provider: Pick<Provider, 'kind'>, account?: Account, includedUsageOnly?: boolean): HTMLElement | undefined {
  const policy = account?.accessPolicy, issue = account?.accessIssue, en = doc.documentElement.lang === 'en';
  if (provider.kind !== 'antigravity' && !issue && (!policy || policy.permissions.orchestrate && policy.permissions.rotate)) return;
  const root = doc.createElement('div'); root.className = 'provider-access-note'; root.dataset.providerAccess = issue?.kind ?? policy?.authKind ?? 'unknown';
  const title = doc.createElement('strong');
  title.textContent = issue ? (en ? 'Provider access needs attention' : 'Accesso al provider da verificare')
    : account?.teamSubscription ? (en ? 'Team subscription' : 'Abbonamento del team')
      : provider.kind === 'antigravity' && !policy?.permissions.orchestrate ? (en ? 'Personal Antigravity · fixed account' : 'Antigravity personale · account fisso')
        : (en ? 'Provider access policy' : 'Regole di accesso del provider');
  const text = doc.createElement('p');
  text.textContent = issue?.message ?? policy?.reason ?? (en
    ? 'Uses the official runtime and sign-in. Consumer accounts are not included in automatic rotation or team pools. A successful sign-in does not attest permission for external orchestration.'
    : 'Usa runtime e accesso ufficiali. Gli account personali non entrano nella rotazione automatica o nei pool del team. Il login riuscito non attesta il permesso per orchestrazione esterna.');
  root.append(title, text);
  if (provider.kind === 'antigravity') {
    const hint = doc.createElement('p'); hint.textContent = en ? 'For shared orchestration, configure Gemini API or another authorized inference provider.' : 'Per l’orchestrazione condivisa configura Gemini API o un altro provider di inferenza autorizzato.';
    const link = doc.createElement('a'); link.href = 'https://antigravity.google/docs/faq'; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = en ? 'Google usage conditions' : 'Condizioni di utilizzo Google';
    if (!includedUsageOnly) root.append(hint);
    root.append(link);
  }
  return root;
}
