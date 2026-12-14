import { createHash } from 'node:crypto';

export const infrastructureReads = [
    'system_info', 'disk_usage', 'process_list', 'network_status', 'container_status',
    'service_status', 'service_logs', 'rpc_health', 'infra_read_file'
] as const;
export type InfrastructureRead = typeof infrastructureReads[number];
export type InfrastructureTool = InfrastructureRead | 'service_restart';
export type InfrastructureOperation =
    | {kind:'inspect-infrastructure'; tool: InfrastructureRead; resource?:string}
    | {kind:'restart-service'; resource:string};

/** Installed by the operator on both ends. Only opaque resource names go to the model.
 * An absent policy disables all host tools. An empty policy enables basic admin metrics. */
export interface InfrastructurePolicy {
    readers?: Record<string,InfrastructureRead[]>;
    services?: Record<string,{unit:string;user?:boolean;restart?:boolean;automatic?:boolean}>;
    rpc?: Record<string,{port:number;chainId?:number}>;
    files?: Record<string,{path:string;sha256:string}>;
}
export const serviceUnit = /^[A-Za-z0-9][A-Za-z0-9_.@-]{0,117}\.service$/u;
const alias = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/u;
function check(condition: unknown): asserts condition {
    if (!condition) throw Object.assign(new Error('Configurazione o richiesta di infrastruttura non autorizzata.'), {code:'INFRA_POLICY',effectDispatched:false});
}
function fields(value:unknown, allowed:string[]) {
    check(value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype);
    check(Object.keys(value).every(key=>allowed.includes(key)));
}
function entries<T>(value: Record<string,T>|undefined): [string,T][] {
    if(value === undefined) return [];
    check(value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value)===Object.prototype);
    const list = Object.entries(value);
    check(list.length<=64 && list.every(([key])=>alias.test(key) && !Object.hasOwn(Object.prototype,key)));
    return list;
}
export function validateInfrastructurePolicy(policy:InfrastructurePolicy): void {
    fields(policy,['readers','services','rpc','files']);
    for (const [,reads] of entries(policy.readers))
        check(Array.isArray(reads) && reads.length<=infrastructureReads.length && reads.every(read=>infrastructureReads.includes(read)));
    const units = new Set<string>();
    for (const [,service] of entries(policy.services)) {
        fields(service,['unit','user','restart','automatic']);
        check(typeof service.unit === 'string' && serviceUnit.test(service.unit) && !service.unit.includes('..') && !service.unit.includes('@.'));
        for(const flag of [service.user,service.restart,service.automatic]) check(flag===undefined || typeof flag==='boolean');
        check(!service.automatic || service.restart === true);
        const id=String(!!service.user)+'/'+service.unit;
        check(!units.has(id)); units.add(id);
    }
    for (const [,endpoint] of entries(policy.rpc)) {
        fields(endpoint,['port','chainId']);
        check(Number.isInteger(endpoint.port) && endpoint.port>0 && endpoint.port<=65535);
        check(endpoint.chainId===undefined || (Number.isSafeInteger(endpoint.chainId) && endpoint.chainId>0));
    }
    for (const [,file] of entries(policy.files)) {
        fields(file,['path','sha256']);
        check(typeof file.sha256==='string' && /^[a-f0-9]{64}$/u.test(file.sha256));
        check(typeof file.path==='string' && file.path.length<=1024 &&
            /^\/(?:etc|srv|opt|mnt|var\/lib|usr\/local\/etc|home)\/[A-Za-z0-9_.\/-]+$/u.test(file.path) &&
            file.path.split('/').slice(1).every(segment=>alias.test(segment) && !/(?:secret|token|password|credential|shadow|passwd|private|keytab|\.key$|\.pem$)/iu.test(segment)));
    }
}

export function infrastructurePolicyDigest(policy?:InfrastructurePolicy):string {
    if (policy === undefined) return '';
    validateInfrastructurePolicy(policy);
    // Both sides may have serialized their configuration in different orders.
    return createHash('sha256').update(JSON.stringify(policy,(_,v)=>
        v && typeof v==='object' && !Array.isArray(v)
            ? Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])) : v)).digest('hex');
}

export function resourceNames(policy:InfrastructurePolicy, tool:InfrastructureTool): string[]|undefined {
    switch (tool) {
        case 'service_restart': return entries(policy.services).filter(([,s])=>s.restart===true).map(([name])=>name);
        case 'service_status': case 'service_logs': return Object.keys(policy.services ?? {});
        case 'rpc_health': return Object.keys(policy.rpc ?? {});
        case 'infra_read_file': return Object.keys(policy.files ?? {});
        default: return undefined;
    }
}

export function requireInfrastructureOperation(operation:InfrastructureOperation, policy?:InfrastructurePolicy): InfrastructurePolicy {
    check(policy);
    validateInfrastructurePolicy(policy);
    const restart = operation.kind==='restart-service';
    fields(operation, restart ? ['kind','resource'] : ['kind','tool','resource']);
    check(restart || (operation.kind==='inspect-infrastructure' && infrastructureReads.includes(operation.tool)));
    const resources = resourceNames(policy,restart ? 'service_restart' : operation.tool);
    check(resources ? typeof operation.resource==='string' && resources.includes(operation.resource) : operation.resource === undefined);
    return policy;
}
