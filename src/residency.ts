import type { Config, SeedProvider } from './config.ts';
import type { Telemetry } from './contracts.ts';
import { isEngineReady, observeResidencyFence, type ResidencyFence } from './adapters/lifecycle.ts';
import { AppError, assert } from './util.ts';

/** Operator inventory. The dated evidence identifies the audit of every ingress in this domain. */
export interface ResidencyPolicy {
    mode: 'observe' | 'guarded';
    service: 'chat' | 'embedding' | 'vision';
    priority: number;
    evictable?: boolean;
    measured?: { at: string; reloadMs: number; byGroupMiB: Record<string, { peak: number; reclaimFloor: number }> };
    maxReloadMs?: number;
    admissionAudit?: { digest: string; at: string; expiresAt: string };
}

export function residencyGroups(provider: SeedProvider, config: Config): string[] {
    return [...new Set([...provider.resourceGroupIds, ...config.resourceGroups.filter(g => g.nodeIds.some(n => provider.nodeIds.includes(n))).map(g => g.id)])].sort();
}

export function validateResidency(provider: SeedProvider, config: Config): void {
    const p = provider.residency;
    if (!p) return;
    const valid = (v: boolean) => assert(v,400,'RESIDENCY_CONFIG','Inventario di residenza, gruppi o misure non validi.');
    valid(['guarded','observe'].includes(p.mode) && ['chat','embedding','vision'].includes(p.service) && Number.isInteger(p.priority) && p.priority >= 0 && p.priority <= 100);
    valid(p.evictable === undefined || typeof p.evictable === 'boolean');
    const groups = residencyGroups(provider, config);
    valid(groups.length > 0 && groups.every(id => config.resourceGroups.some(g=>g.id===id)));
    if (p.measured) {
        valid(Number.isFinite(Date.parse(p.measured.at)) && Number.isSafeInteger(p.measured.reloadMs) && p.measured.reloadMs >= 0);
        valid(!!p.measured.byGroupMiB && Object.keys(p.measured.byGroupMiB).sort().join(',') === groups.join(','));
        for (const m of Object.values(p.measured.byGroupMiB)) valid(!!m && Number.isSafeInteger(m.peak) && m.peak > 0 && Number.isSafeInteger(m.reclaimFloor) && m.reclaimFloor >= 0 && m.reclaimFloor <= m.peak);
    }
    if (p.mode === 'guarded') {
        const a=p.admissionAudit, activation=provider.activation;
        valid(Boolean(a && /^[a-f0-9]{64}$/.test(a.digest) && Number.isFinite(Date.parse(a.at)) && Date.parse(a.expiresAt)>Date.parse(a.at) && Date.parse(a.expiresAt)-Date.parse(a.at)<=30*86400000));
        valid(Boolean(p.measured && Number.isSafeInteger(p.maxReloadMs) && p.maxReloadMs! >= 0 && activation?.nodeProtocol && activation.switchUrl && (activation.switchSecretEnv || activation.lifecycleSecretEnv) && /^\/node\/v1\/lifecycle\/[\w-]+$/.test(new URL(activation.switchUrl).pathname)));
    }
}

function wait(message: string): never { throw new AppError(409,'RESIDENCY_WAIT',message); }
function recent(date: string|undefined, now: number, age: number): boolean {
    const span=now-Date.parse(date ?? '');
    return span>=0 && span<=age;
}

/** Called under the coordinator lease, immediately before any autonomous cold switch. */
export async function residencyFence(provider: SeedProvider, config: Config, telemetry: ReadonlyMap<string,Telemetry>, signal: AbortSignal): Promise<ResidencyFence|undefined> {
    const policy=provider.residency;
    if (!policy) return undefined;
    const now=Date.now(), spec=provider.activation, audit=policy.admissionAudit, measurement=policy.measured;
    if (policy.mode!=='guarded' || !spec?.nodeProtocol || !audit || !measurement || !recent(audit.at,now,30*86400000) || Date.parse(audit.expiresAt)<=now)
        wait('Residenza in osservazione. Per un cambio automatico occorre un dominio di ammissione verificato.');
    const groups=residencyGroups(provider,config);
    if (!recent(measurement.at,now,7*86400000) || measurement.reloadMs>policy.maxReloadMs!) wait('Caricamento privo di una misura recente entro il budget.');
    const fence=await observeResidencyFence(spec,groups,signal);
    const reclaim=new Map<string,number>();
    for (const other of config.providers) {
        if (other.id===provider.id || !residencyGroups(other,config).some(id=>groups.includes(id))) continue;
        const peer=other.residency, source=other.activation;
        // A disabled or stopped service can still be started by a registered external client.
        // In particular, an unreachable endpoint cannot prove that its service is absent.
        if (!peer || !source || !source.nodeProtocol || !source.switchUrl || new URL(source.switchUrl).origin!==new URL(spec.switchUrl!).origin ||
            peer.admissionAudit?.digest !== audit.digest || peer.mode !== 'guarded' || !recent(peer.admissionAudit.at,now,30*86400000) || Date.parse(peer.admissionAudit.expiresAt)<=now ||
            !peer.evictable || peer.priority>=policy.priority || !peer.measured || !recent(peer.measured.at,now,7*86400000) || peer.measured.reloadMs > policy.maxReloadMs!)
            wait('Il cambio potrebbe rimuovere un servizio protetto o privo di misure attendibili.');
        if (await isEngineReady(source,signal)) for (const id of groups) {
            // Aliases can name the same allocation. Never add assumed reclaim from two aliases.
            const floor=peer.measured.byGroupMiB[id]?.reclaimFloor ?? 0;
            reclaim.set(id,Math.max(reclaim.get(id) ?? 0,floor));
        }
    }
    // Remote readiness can take several seconds per peer. Freshness is judged
    // at the decision, not against the time captured before those awaits.
    const decidedAt = Date.now();
    if (!recent(measurement.at, decidedAt, 7 * 86400000) || Date.parse(audit.expiresAt) <= decidedAt)
        wait('Misura o attestazione scaduta durante la verifica di residenza.');
    for (const peer of config.providers.filter(p => p.id !== provider.id && residencyGroups(p, config).some(id => groups.includes(id)))) {
        if (!recent(peer.residency?.measured?.at, decidedAt, 7 * 86400000) || Date.parse(peer.residency?.admissionAudit?.expiresAt ?? '') <= decidedAt)
            wait('Misura o attestazione di un servizio coinvolto scaduta durante la verifica.');
    }
    for (const id of groups) {
        const group=config.resourceGroups.find(g=>g.id===id);
        if (group?.nodeIds.length!==1) wait('Serve una misura di memoria distinta per ciascun gruppo fisico.');
        const host=config.nodes.find(n=>n.id===group.nodeIds[0]), sample=telemetry.get(group.nodeIds[0]);
        if (!host || !sample || sample.status!=='online' || sample.quality!=='measured' || !['cuda','strix'].includes(host.kind)) wait('Telemetria fisica non disponibile.');
        const [total,used]=host.kind==='cuda' ? ['gpuMemoryTotalBytes','gpuMemoryUsedBytes'] as const : ['ramTotalBytes','ramUsedBytes'] as const;
        if (![total,used].every(k=>recent(sample.metricObservedAt?.[k] ?? sample.observedAt,decidedAt,30000) && Number.isSafeInteger(sample[k]) && sample[k]!>=0) || sample[total]! < sample[used]!)
            wait('Telemetria della memoria scaduta o incompleta.');
        if ((sample[total]!-sample[used]!)/1048576+(reclaim.get(id) ?? 0)<measurement.byGroupMiB[id].peak) wait('Memoria recuperabile insufficiente per il picco misurato.');
    }
    if (Date.parse(audit.expiresAt)<=Date.now()) wait('Attestazione del dominio scaduta durante la verifica.');
    return fence;
}
