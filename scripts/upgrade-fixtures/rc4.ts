/** RC4 persistence fixtures. Only the passed disposable Store is written.
 * Receipts and Git object IDs are synthetic; no command, provider or Git remote
 * is contacted. The release and ledger APIs themselves come from the baseline.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { Catalog } from '../../src/catalog.ts';
import { defaultConfig } from '../../src/config.ts';
import type { Account, Evidence, ModelRoute, Project, Run, User, VerificationReceipt } from '../../src/contracts.ts';
import { QuotaCredits } from '../../src/quota-credit.ts';
import * as releases from '../../src/release-candidates.ts';
import { Scheduler } from '../../src/scheduler.ts';
import { SessionState } from '../../src/session-state.ts';
import type { PickerPreference } from '../../src/session-types.ts';
import type { Store } from '../../src/store.ts';
import { hash, now } from '../../src/util.ts';

type Check = (condition: unknown, name: string) => void;
interface Modules {
    QuotaCredits: typeof QuotaCredits;
    Catalog: typeof Catalog;
    Scheduler: typeof Scheduler;
    SessionState: typeof SessionState;
    releases: typeof releases;
}
export const currentModules: Modules = { QuotaCredits, Catalog, Scheduler, SessionState, releases };
export async function baselineModules(root: string): Promise<Modules> {
    const load = (name: string) => import(pathToFileURL(path.join(root, 'src', name + '.ts')).href);
    const [credits, catalog, scheduler, session, release] = await Promise.all([
        load('quota-credit'), load('catalog'), load('scheduler'), load('session-state'), load('release-candidates')
    ]);
    return { QuotaCredits: credits.QuotaCredits, Catalog: catalog.Catalog, Scheduler: scheduler.Scheduler,
        SessionState: session.SessionState, releases: release } as Modules;
}
const same = isDeepStrictEqual;
export const rc4Kinds = ['module-promotion', 'module-promotion-log'];
export function sessionWithCatalog(store: Store, modules = currentModules): SessionState {
    const config = { ...defaultConfig(), nodes: [], links: [], resourceGroups: [], targets: [], providers: [] };
    return new modules.SessionState(store, new modules.Catalog(store, config, new modules.Scheduler([])));
}
function rejects(code: string, action: () => unknown): boolean {
    try { action(); return false; } catch (error) { return (error as { code?: string }).code === code; }
}
function ledgerRows(store: Store) {
    return {
        clock: store.db.prepare('SELECT singleton,seq FROM quota_credit_clock ORDER BY singleton').all(),
        attempts: store.db.prepare('SELECT * FROM quota_credit_attempts ORDER BY id').all(),
        windows: store.db.prepare('SELECT * FROM quota_credit_windows ORDER BY domain,dimension').all()
    };
}
export interface RC4Fixture {
    project: Project;
    owner: User;
    colleague: User;
    accounts: [Account, Account, Account];
    reserved: string;
    sent: string;
    ledger: ReturnType<typeof ledgerRows>;
    dossier: ReturnType<typeof releases.candidates>;
    promotion: releases.ModulePromotion;
    routing: PickerPreference;
}
export function seedRC4(store: Store, modules: Modules, project: Project, owner: User, colleague: User, check: Check): RC4Fixture {
    const quota = { source: 'provider' as const, observedAt: now(), remainingRequests: 2,
        requestResetAt: new Date(Date.now() + 86400000).toISOString() };
    const primary = store.put<Account>('account', { ...store.require<Account>('account', 'fixture-account'), quotaDomain: 'Fixture shared domain', quota });
    const peer = store.put<Account>('account', { ...primary, id: 'fixture-account-peer', label: 'Second account, same quota', hasSecret: false });
    const otherOwner = store.put<Account>('account', { ...primary, id: 'fixture-account-other-owner', ownerId: colleague.id, label: 'Separate owner', hasSecret: false });
    store.put<ModelRoute>('model', { ...store.require<ModelRoute>('model', 'fixture-model'), id: 'fixture-model-peer', accountId: peer.id });
    const credits = new modules.QuotaCredits(store);
    credits.observe(primary, { state: 'known', source: 'provider-headers', observedAt: quota.observedAt,
        remainingRequests: quota.remainingRequests, requestResetAt: quota.requestResetAt }, credits.sampling());
    const reserved = credits.reserve(primary, primary.quota, owner.id, 'fixture-model', 32);
    const sent = credits.reserve(peer, peer.quota, owner.id, 'fixture-model-peer', 48);
    credits.send(sent, peer, peer.quota, 48);
    check(credits.receipt(reserved, owner.id)?.phase === 'reserved' && credits.receipt(sent, owner.id)?.phase === 'sent', 'rc4_baseline_creates_reserved_and_sent_credit_receipts');
    check([primary, peer].every(account => credits.inspect(account, account.quota)[0]?.available === 0), 'rc4_baseline_accounts_share_one_quota_domain');
    check(credits.inspect(otherOwner, otherOwner.quota)[0]?.available === 2, 'rc4_quota_domain_does_not_merge_different_owners');
    check(rejects('QUOTA', () => credits.reserve(peer, peer.quota, owner.id, 'fixture-model-peer', 1)), 'rc4_exhausted_domain_rejects_additional_reservation');
    check(!credits.receipt(sent, colleague.id), 'rc4_credit_receipts_are_private_to_request_actor');

    const profile = modules.releases.releaseProfile(store, owner, project, {
        label: 'Synthetic RC module history', modules: [{ name: 'shared', path: 'src/shared.ts' }], reviewPaths: []
    })!;
    project = store.put<Project>('project', { ...project, releaseProfile: profile, workspaceIsolation: 'git-worktree', verifyRecipeIds: ['fixture-verify'] });
    const completed = store.require<Run>('run', 'fixture-completed-run');
    const baseEvidence = store.require<Evidence>('evidence', 'fixture-evidence');
    let promotion: releases.ModulePromotion | undefined;
    for (const revision of [1, 2]) {
        const runId = revision === 1 ? completed.id : 'fixture-module-version-2';
        const evidenceId = revision === 1 ? baseEvidence.id : 'fixture-module-evidence-2';
        const taskId = runId + '-task';
        store.put('evidence', { ...baseEvidence, id: evidenceId, runId, taskId, title: 'fixture-verify' });
        const commit = (revision === 1 ? 'b' : 'c').repeat(40), digest = hash('synthetic-verification-' + revision);
        const receipt: VerificationReceipt = { digest, artifactDigest: hash('synthetic-artifact-' + revision),
            workspaceDigest: hash('synthetic-workspace-' + revision), definitionDigest: hash('synthetic-definition'),
            gitCommit: commit, candidateCommit: commit, verifiedAt: now(), evidenceIds: [evidenceId] };
        const run: Run = { ...completed, id: runId, tasks: [{ ...completed.tasks[0], id: taskId, runId, evidenceIds: [evidenceId] }],
            spec: { capturedAt: now(), routes: project.routes, verifyRecipeIds: project.verifyRecipeIds,
                workspaceIsolation: 'git-worktree', releaseProfile: profile },
            worktree: { workspace: '.yed1z-worktrees/synthetic-' + revision, baseCommit: 'a'.repeat(40), sourceRepository: 'synthetic-repository',
                state: 'promoted', createdAt: now(), candidateCommit: commit, promotedRef: 'refs/heads/synthetic-rc-' + revision,
                promotedDigest: digest, promotedBy: owner.id, promotedAt: now() }, verification: receipt, verificationPassed: true };
        receipt.deliveryBill = modules.releases.candidateBill(store, run, receipt, [{ ...profile.modules[0], objectId: commit, objectType: 'blob', mode: '100644' }], []);
        store.put('run', run);
        const input = { runId, billDigest: receipt.deliveryBill.digest, module: 'shared', expectedRevision: revision - 1 };
        if (revision === 2) check(rejects('MODULE_CHANGED', () => modules.releases.publishModule(store, owner, project.id,
            { ...input, expectedRevision: 0 })), 'rc4_module_publication_rejects_stale_revision');
        promotion = modules.releases.publishModule(store, owner, project.id, input).promotion;
    }
    const dossier = modules.releases.candidates(store, owner, project.id);
    check(dossier.items.length === 2 && dossier.items[0].moduleStates[0].state === 'tested' && dossier.items[1].moduleStates[0].state === 'update-available', 'rc4_baseline_dossier_tracks_two_distinct_tested_module_versions');
    check(promotion?.revision === 2 && store.all('module-promotion-log').length === 2, 'rc4_baseline_module_history_has_two_publications');
    return { project, owner, colleague, accounts: [primary, peer, otherOwner], reserved, sent,
        ledger: ledgerRows(store), dossier, promotion: promotion!,
        routing: { strategy: 'auto', fallbackRouteIds: ['fixture-model-peer'], optimization: 'least-cost',
            maxWaitMs: 2500, inputTokensEstimate: 256, outputTokensEstimate: 64, minimumQualityTier: 2 } };
}
export function verifyRC4Preserved(store: Store, modules: Modules, fixture: RC4Fixture, check: Check, exactLedger: boolean): void {
    if (exactLedger) check(same(ledgerRows(store), fixture.ledger), 'rc4_credit_clock_windows_and_receipts_preserved_exactly');
    for (const account of fixture.accounts) check(same(store.require<Account>('account', account.id), account), 'rc4_account_' + account.id + '_quota_domain_and_owner_preserved');
    const dossier = modules.releases.candidates(store, fixture.owner, fixture.project.id);
    check(same(dossier, fixture.dossier), 'rc4_candidate_bills_module_versions_and_historical_states_preserved');
    check(same(modules.releases.candidates(store, fixture.colleague, fixture.project.id), fixture.dossier), 'rc4_project_viewer_can_read_preserved_dossier');
    const publication = { runId: fixture.promotion.runId, billDigest: fixture.promotion.billDigest, module: 'shared', expectedRevision: 2 };
    check(rejects('FORBIDDEN', () => modules.releases.publishModule(store, fixture.colleague, fixture.project.id, publication)), 'rc4_project_viewer_cannot_publish_module');
    const result = modules.releases.publishModule(store, fixture.owner, fixture.project.id, publication);
    check(same(result.promotion, fixture.promotion) && store.all('module-promotion-log').length === 2, 'rc4_publication_retry_keeps_existing_revision_and_history');
}
export function recoverRC4Credits(store: Store, modules: Modules, fixture: RC4Fixture, check: Check): void {
    const credits = new modules.QuotaCredits(store), [primary, peer, otherOwner] = fixture.accounts;
    credits.recover();
    check(credits.receipt(fixture.reserved, fixture.owner.id)?.phase === 'cancelled', 'rc4_recovery_releases_only_unsent_credit');
    check(credits.receipt(fixture.sent, fixture.owner.id)?.phase === 'uncertain', 'rc4_dispatched_credit_remains_charged_after_recovery');
    check([primary, peer].every(account => {
        const counter = credits.inspect(account, account.quota)[0];
        return counter?.available === 1 && counter.committed === 1 && counter.reserved === 0;
    }), 'rc4_recovery_does_not_recreate_dispatched_credit_in_shared_domain');
    check(credits.inspect(otherOwner, otherOwner.quota)[0]?.available === 2, 'rc4_recovery_keeps_owner_domains_independent');
    const remaining = credits.reserve(peer, peer.quota, fixture.owner.id, 'fixture-model-peer', 1);
    check(rejects('QUOTA', () => credits.reserve(primary, primary.quota, fixture.owner.id, 'fixture-model', 1)), 'rc4_recovered_credit_admits_exactly_one_remaining_request');
    credits.cancel(remaining);
    check(credits.inspect(primary, primary.quota)[0]?.available === 1, 'rc4_cancelling_new_unsent_reservation_keeps_uncertain_charge');
}
export function verifyPickerCAS(state: SessionState, fixture: RC4Fixture, conversationId: string, expectedRevision: number, check: Check,
    expectedRouting = fixture.routing): void {
    const saved = state.draft(fixture.owner, fixture.project.id, conversationId);
    check(saved.revision === expectedRevision && same(saved.routing, expectedRouting), 'rc4_picker_routing_and_revision_preserved');
    check(rejects('DRAFT_CONFLICT', () => state.saveDraft(fixture.owner, fixture.project.id, conversationId,
        { text: 'Stale client must not overwrite routing', attachmentIds: [], routeId: '', expectedRevision: expectedRevision - 1, routing: null })), 'rc4_stale_picker_client_cannot_overwrite_draft_or_routing');
    check(same(state.draft(fixture.owner, fixture.project.id, conversationId), saved), 'rc4_picker_conflict_leaves_current_state_unchanged');
}
