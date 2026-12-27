import path from 'node:path';
import os from 'node:os';
import { constants } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Config } from './config.ts';
import type { NodeConfig, User } from './contracts.ts';
import type { Store } from './store.ts';
import { execute, quoteRemote, type ExecutionTarget } from './execution/index.ts';
import { runProcess } from './execution/process.ts';
import { infrastructurePolicyDigest } from './execution/infrastructure-policy.ts';
import { machineFingerprint, workbenchProtectedPath } from './execution/workbench-fs.ts';
import { previewSshImport } from './workbench-server-import.ts';
import { SERVER_INSTALL_PROGRAM, SERVER_PROBE_PROGRAM } from './workbench-provision-programs.ts';
import type { ServerAttestation, ServerProvisionPreview, SshImportPreview, WorkbenchServer } from './workbench-types.ts';
import { AppError, assert, hash, id, now } from './util.ts';

interface Probe {peerUid?:number;journalGeneration?:number;home:string;rootPath:string;nodePath:string;nodeVersion:string;hostname:string;machineIdentity:string;journals:string[];journalIdentities:Record<string,string>;}
interface ProvisionRecord extends ServerProvisionPreview {peerUid?:number;ownerId:string;serverVersion:number;home:string;target:ExecutionTarget;node:NodeConfig;configDigest:string;configSnapshot:string;existingJournal:boolean;journalIdentity?:string;status:'preview'|'installing'|'installed'|'failed';refresh?:boolean;}
interface DurableTarget {id:string;schema:1;target:ExecutionTarget;node:NodeConfig;nodeCreated:boolean;runnerDigest:string;createdAt:string;machineIdentity?:string;
    /** A fleet rollout records this alongside the new pointer only after
     * verifying both runner digests, SSH destination and unchanged journal. */
    runnerRefresh?:{serverId:string;machineIdentity:string;from:string;to:string;previousTargetHash:string};
}
export type ProvisionTransport=(alias:string,nodePath:string,program:string,input:unknown,signal:AbortSignal,sshPort?:number)=>Promise<unknown>;
const recordKind='workbench-provision',targetKind='workbench-target';

/** Only the installed bundle path may differ. Both installations must be
 * attested for this server and machine, including the active target policy. */
export function priorRunnerInstalls(store:Store, serverId:string, target:ExecutionTarget):ExecutionTarget[] {
    const path=target.remoteRunner;
    const suffix=/\/installs\/[a-f0-9]{64}\/runner\.mjs$/;
    if (target.kind!=='ssh' || !path || !suffix.test(path) || !target.resourceMachineId) return [];
    const saved=store.get<DurableTarget>(targetKind,'target:'+target.id);
    if (!saved?.machineIdentity || JSON.stringify(saved.target)!==JSON.stringify(target)) return [];
    const pathFor=(digest:string)=>path.replace(suffix, '/installs/'+digest+'/runner.mjs');
    if (path!==pathFor(saved.runnerDigest)) return [];
    const upgrade=saved.runnerRefresh;
    if (upgrade && upgrade.serverId===serverId && upgrade.machineIdentity===saved.machineIdentity &&
        upgrade.to===saved.runnerDigest && upgrade.from!==upgrade.to && /^[a-f0-9]{64}$/.test(upgrade.from)) {
        const previous={...target,remoteRunner:pathFor(upgrade.from)};
        if (hash(JSON.stringify(previous))===upgrade.previousTargetHash) return [previous];
    }
    const records=store.all<ProvisionRecord>(recordKind).filter(record=>
        record.status==='installed' && record.serverId===serverId && record.machineIdentity===saved.machineIdentity &&
        record.target.id===target.id && /^[a-f0-9]{64}$/.test(record.runnerDigest) &&
        record.target.remoteRunner===pathFor(record.runnerDigest) &&
        JSON.stringify({...record.target,remoteRunner:target.remoteRunner})===JSON.stringify(target));
    if (!records.some(record=>record.refresh && record.runnerDigest===saved.runnerDigest)) return [];
    return records.filter(record=>record.runnerDigest!==saved.runnerDigest).map(record=>record.target);
}

// A non-interactive SSH session may omit the user's bin directory. Find an
// executable that can run the probe, which verifies the exact Node version.
// A real probe failure is final. Installation always uses its attested path.
const probeLauncher = [
    'configured=$(command -v "$1");',
    'shift;',
    'for candidate in "$configured" "$(command -v node)" "$HOME/.local/bin/node" "$HOME"/.local/node-v24.*-linux-*/bin/node; do',
    '  [ -f "$candidate" ] && [ -x "$candidate" ] || continue;',
    '  "$candidate" -e \'require("node:fs")\' </dev/null >/dev/null 2>&1 || continue;',
    '  exec "$candidate" "$@";',
    'done;',
    'echo NODE24_REQUIRED >&2; exit 127',
].join(' ');

export async function sshProvisionTransport(alias:string,nodePath:string,program:string,input:unknown,signal:AbortSignal,sshPort?:number):Promise<unknown> {
    assert(/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,249}$/u.test(alias),400,'SSH_ALIAS','Alias SSH non valido.');
    const args = program === SERVER_PROBE_PROGRAM
        ? ['/bin/sh','-c',probeLauncher,'yed1z-probe',nodePath,'-e',program]
        : [nodePath,'-e',program];
    const command = args.map(quoteRemote).join(' ');
    assert(sshPort===undefined||Number.isInteger(sshPort)&&sshPort>0&&sshPort<=65535,400,'SSH_PORT','Porta SSH configurata non valida.');
    const result=await runProcess(['ssh','-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10','-o','ServerAliveInterval=10','-o','ServerAliveCountMax=2',...(sshPort?['-p',String(sshPort)]:[]),'--',alias,command],{signal,timeoutMs:60000,input:JSON.stringify(input)});
    if(!result.ok) {
        if(/NODE24_REQUIRED|node:.*not found|node: command not found/u.test(result.output)) throw new AppError(409,'NODE24_REQUIRED','Installa Node.js 24.15+ sul server (PATH, ~/.local/bin/node o ~/.local/node-v24.*-linux-*/bin/node), poi ripeti la preparazione.');
        if(/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/u.test(result.output)) throw new AppError(409,'SSH_HOST_KEY','Host SSH non verificato. Verifica la fingerprint nel known_hosts del coordinator prima della preparazione.');
        if(/Permission denied|Authentication failed/u.test(result.output)) throw new AppError(409,'SSH_AUTH','Autenticazione SSH non disponibile al coordinator. Configura una chiave o un agent autorizzato per questo alias; nessuna chiave privata viene importata dal browser.');
        if(/JOURNAL_GENERATION|JOURNAL_DISAPPEARED|JOURNAL_APPEARED|JOURNAL_REPLACED|IMMUTABLE_CONFLICT|MACHINE_CHANGED|ROOT_CHANGED|SYMLINK_DIRECTORY/u.test(result.output)) throw new AppError(409,'PROVISION_CHANGED','Identità, journal, generazione o file di installazione non coincidono con l’anteprima. Verifica il nodo senza cancellare ricevute o abbassare generazioni.');
        throw new AppError(502,'SSH_PROVISION','Preparazione SSH non completata. Controlla raggiungibilità, Node 24, permessi della root e stato del journal. L’installazione non viene attivata senza verifica.');
    }
    const line=result.output.split('\n').findLast(line=>line.startsWith('YED1Z_PROVISION_JSON:'));
    assert(line,502,'SSH_PROVISION','Il server non ha restituito una ricevuta verificabile.');return JSON.parse(line.slice('YED1Z_PROVISION_JSON:'.length));
}

export class WorkbenchProvisioner {
    readonly store:Store;readonly config:Config;readonly transport:ProvisionTransport;readonly sshConfig:string;readonly bundlePath?:string;
    readonly attest:typeof execute;
    constructor(store:Store,config:Config,options:{transport?:ProvisionTransport;sshConfig?:string;bundlePath?:string;attest?:typeof execute}={}) {
        this.store=store;this.config=config;this.transport=options.transport||sshProvisionTransport;this.sshConfig=options.sshConfig||path.join(os.homedir(),'.ssh','config');this.bundlePath=options.bundlePath;this.attest=options.attest||execute;
        for(const record of store.all<DurableTarget>(targetKind)) {
            assert(record.schema===1 && /^ssh_[a-f0-9]{24}$/u.test(record.target.id) && record.target.kind==='ssh' && record.target.workspaceSubdirectoriesOnly===true && !!record.target.resourceMachineId && !!record.target.runnerStateDirectory,500,'PROVISION_STATE','Target persistente non valido.');
            this.activate(record);
        }
    }
    private admin(user:User):void {assert(this.store.require<User>('user',user.id).role==='admin',403,'ADMIN_REQUIRED','Preparazione server riservata all’amministratore.');}
    async aliases(user:User):Promise<SshImportPreview> {this.admin(user);return previewSshImport(await this.source());}
    async source():Promise<string> {
        let handle;
        try {handle=await open(this.sshConfig,constants.O_RDONLY|constants.O_NOFOLLOW);const stat=await handle.stat();assert(stat.isFile()&&stat.size<=128000,413,'SSH_IMPORT','Il config SSH del coordinator supera 128 KB.');return await handle.readFile('utf8');}
        catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')throw new AppError(409,'SSH_CONFIG_MISSING','Configura gli alias SSH in ~/.ssh/config del coordinator. Il config del PC non viene usato automaticamente.');throw error;}
        finally{await handle?.close();}
    }
    private async bundle():Promise<Buffer> {
        for(const candidate of this.bundlePath?[this.bundlePath]:[fileURLToPath(new URL('./runner.mjs',import.meta.url)),fileURLToPath(new URL('../dist/runner.mjs',import.meta.url))]) {
            try{const bytes=await readFile(candidate);assert(bytes.length<=16000000,413,'RUNNER_BUNDLE','Bundle runner troppo grande.');return bytes;}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
        }throw new AppError(409,'RUNNER_BUILD','Compila il gateway: dist/runner.mjs deve essere disponibile prima della preparazione.');
    }
    canUpdate(server:Pick<WorkbenchServer,'id'|'targetId'>):boolean {
        return !!server.targetId && this.config.serverInfrastructure?.[server.id]?.targetId===server.targetId &&
            !!this.store.get<DurableTarget>(targetKind,'target:'+server.targetId);
    }
    private activationTarget(record:DurableTarget):ExecutionTarget {
        const target=structuredClone(record.target);
        const id=target.infrastructureServerId;
        if(id) {
            const current=this.config.serverInfrastructure?.[id];
            // A saved installation is not itself a grant. Changes revoke first.
            if(current?.targetId!==target.id || infrastructurePolicyDigest(current.policy)!==infrastructurePolicyDigest(target.infrastructure))
                delete target.infrastructure;
        }
        return target;
    }
    /** A coordinator may move onto a registered workbench host under a separate
     * account. Only refresh an installation that already owns this exact journal.
     * HOME is not proof of account separation in a mounted service environment. */
    private assertPeerRefresh(serverId:string, previous:ExecutionTarget|undefined,
        peer:{peerUid?:number;home:string;machineIdentity:string;journalIdentity?:string},observed?:ServerAttestation) {
        const uid=process.getuid?.(), targetId=previous?.id;
        const saved=targetId && this.store.get<DurableTarget>(targetKind,'target:'+targetId);
        const server=this.store.get<WorkbenchServer>('workbench-server',serverId);
        const root=server?.observation, journal=path.posix.join(peer.home,'.local/share/yed1z-runner');
        const prior=this.store.all<ProvisionRecord>(recordKind).findLast(item=>item.status==='installed' &&
            item.serverId===serverId && item.target.id===targetId && item.existingJournal &&
            item.target.remoteConfig===previous?.remoteConfig && item.machineIdentity===peer.machineIdentity);
        assert(previous && saved && saved.machineIdentity===peer.machineIdentity &&
            previous.kind==='ssh' && previous.workspaceSubdirectoriesOnly===true && previous.infrastructureServerId===serverId &&
            previous.resourceMachineId===peer.machineIdentity && previous.workspaceRoot===peer.home &&
            previous.runnerStateDirectory===journal && !!previous.runnerGeneration &&
            !!uid && process.geteuid?.()===uid && Number.isSafeInteger(peer.peerUid) && (peer.peerUid??0)>0 && peer.peerUid!==uid &&
            peer.home!=='/' && !workbenchProtectedPath(peer.home) && !!peer.journalIdentity &&
            prior && prior.journalIdentity===peer.journalIdentity && prior.journalDirectory===journal &&
            prior.target.runnerGeneration===previous.runnerGeneration && prior.sshAlias===previous.sshHost &&
            prior.home===peer.home && (prior.peerUid===undefined || prior.peerUid===peer.peerUid) &&
            server?.state==='verified' && server.source==='ssh-import' && server.sshAlias===previous.sshHost &&
            server.targetId===targetId && server.rootPath===peer.home && root?.targetId===targetId &&
            root.machineIdentity===peer.machineIdentity && root.path===peer.home && root.rootPath===peer.home &&
            root.resourceMachineId===previous.resourceMachineId && root.runnerStateDirectory===journal &&
            root.runnerGeneration===previous.runnerGeneration && !!root.directoryIdentity,
            409,'LOCAL_ALIAS','Per il server del coordinator è consentito solo aggiornare un runner già verificato, con account e registro separati.');
        if(observed)assert(observed.schema==='yed1z.workspace.v1' && observed.targetId===targetId &&
            observed.machineIdentity===root.machineIdentity && observed.directoryIdentity===root.directoryIdentity &&
            observed.path===root.path && observed.rootPath===root.rootPath && observed.relativePath==='.' &&
            observed.runnerStateDirectory===journal && observed.runnerGeneration===previous.runnerGeneration &&
            observed.resourceMachineId===previous.resourceMachineId,
            409,'TOPOLOGY_CHANGED','Identità del runner o cartella del server cambiata.');
    }
    private assertRefresh(record:ProvisionRecord,server:Pick<WorkbenchServer,'id'|'targetId'>):void {
        if(!record.refresh) return;
        const desired=this.config.serverInfrastructure?.[server.id];
        const saved=this.store.get<DurableTarget>(targetKind,'target:'+record.target.id);
        assert(saved && record.target.id===server.targetId && record.target.infrastructureServerId===server.id &&
            desired?.targetId===server.targetId && infrastructurePolicyDigest(desired.policy)===infrastructurePolicyDigest(record.target.infrastructure) &&
            JSON.stringify(this.activationTarget(saved))===JSON.stringify(this.config.targets.find(t=>t.id===server.targetId)),
            409,'TOPOLOGY_CHANGED','Autorizzazioni o server cambiati. Ripeti la verifica.');
        const busy=this.store.db.prepare(`SELECT 1 FROM entities WHERE kind='run'
            AND json_extract(data,'$.status') NOT IN ('succeeded','failed','cancelled','interrupted','blocked')
            AND json_extract(data,'$.spec.targetId')=? LIMIT 1`).get(server.targetId!);
        assert(!busy,409,'RUNNER_BUSY','Attendi la conclusione delle attività sul server prima di aggiornare il runner.');
    }
    private activate(record:DurableTarget,refresh=false):void {
        const existing=this.config.targets.find(t=>t.id===record.target.id);
        const target=this.activationTarget(record);
        assert(!existing || refresh || hash(JSON.stringify(existing))===hash(JSON.stringify(target)),409,'TARGET_CONFLICT','Un target esistente usa una configurazione diversa.');
        assert(existing||this.config.targets.length<200,413,'TARGET_LIMIT','Limite di 200 target registrati raggiunto.');
        if(!existing)this.config.targets.push(target);
        else if(refresh)this.config.targets[this.config.targets.indexOf(existing)]=target;
        if(!this.config.nodes.some(n=>n.id===record.node.id))this.config.nodes.push(structuredClone(record.node));
    }
    async preview(user:User,server:Pick<WorkbenchServer,'id'|'version'|'sshAlias'|'targetId'>,rootPath?:string,signal=AbortSignal.timeout(90000)):Promise<ServerProvisionPreview> {
        this.admin(user);const aliases=await this.aliases(user),alias=server.sshAlias;
        const refresh=this.canUpdate(server);
        const previous=refresh ? this.config.targets.find(t=>t.id===server.targetId) : undefined;
        if(refresh) {
            assert(previous && previous.sshHost===alias && (!rootPath || rootPath===previous.workspaceRoot) &&
                (!previous.infrastructureServerId || previous.infrastructureServerId===server.id),
                409,'TARGET_CONFLICT','L’aggiornamento richiede lo stesso server e la stessa cartella.');
            rootPath=previous.workspaceRoot;
        }
        assert(alias&&aliases.aliases.some(a=>a.alias===alias),409,'SSH_ALIAS_NOT_CONFIGURED','Questo alias non esiste nel config SSH del coordinator. Configuralo e verifica l’accesso SSH; importare metadata dal PC non trasferisce credenziali.');
        const known=this.config.targets.find(t=>t.kind==='ssh'&&t.sshHost===alias),launcher=known?.remoteNode||'node';
        const local=await machineFingerprint();
        const refreshJournal=previous?.resourceMachineId===local ? previous.runnerStateDirectory : undefined;
        const bundle=await this.bundle(),probe=await this.transport(alias,launcher,SERVER_PROBE_PROGRAM,{rootPath,refreshJournal,journalDirectories:this.config.targets.map(t=>t.runnerStateDirectory).filter(Boolean),knownNodePaths:this.config.targets.map(t=>t.remoteNode).filter(Boolean)},signal,known?.sshPort) as Probe;
        assert(/^machine-sha256:[a-f0-9]{64}$/u.test(probe.machineIdentity)&&path.isAbsolute(probe.home)&&path.isAbsolute(probe.rootPath)&&path.isAbsolute(probe.nodePath)&&/^v24\./u.test(probe.nodeVersion),502,'PROVISION_PROBE','Attestazione SSH non valida.');
        assert(!workbenchProtectedPath(probe.rootPath),403,'PROTECTED_PATH','Scegli la home o una cartella di progetto, senza credenziali.');
        const peer=probe.machineIdentity===local;
        if(peer) {
            assert(previous && refreshJournal && probe.journalGeneration===previous.runnerGeneration &&
                probe.nodePath===previous.remoteNode && probe.rootPath===previous.workspaceRoot,
                409,'LOCAL_ALIAS','L’alias punta al coordinator. Non è possibile installare un secondo runner.');
            this.assertPeerRefresh(server.id,previous,{...probe,journalIdentity:probe.journalIdentities?.[refreshJournal]});
        }
        const observations=await Promise.all(this.config.targets.filter(t=>t.kind==='ssh').map(async target=>{
            try {const observed=await this.attest({target,workspace:'.',operation:{kind:'attest-workspace'},signal,approve:async()=>false});assert(observed.ok,503,'TOPOLOGY_UNVERIFIED','Target non verificato.');return{target,observed:observed.data as ServerAttestation,identity:(observed.data as ServerAttestation).machineIdentity};}
            catch{throw new AppError(409,'TOPOLOGY_UNVERIFIED','Non tutti i runner registrati sono raggiungibili e aggiornati. Verifica prima le identità fisiche: un nuovo alias non deve creare un journal parallelo.');}
        }));this.admin(user);
        const sameMachine=observations.filter(o=>o.identity===probe.machineIdentity);
        for(const {target,observed} of sameMachine) assert(!!observed.runnerStateDirectory&&observed.runnerStateDirectory===target.runnerStateDirectory&&observed.resourceMachineId===(target.resourceMachineId||'node:'+target.nodeId)&&observed.runnerGeneration===(target.runnerGeneration||1),409,'TOPOLOGY_UNVERIFIED','Allinea resourceMachineId, runnerStateDirectory e generazione fra coordinator e nodo prima di aggiungere alias.');
        const matches=sameMachine.map(o=>o.target);
        const identities=new Set(matches.map(t=>t.resourceMachineId||'node:'+t.nodeId));
        const journals=new Set(matches.map(t=>t.runnerStateDirectory||path.posix.join(probe.home,'.local/share/yed1z-runner')));
        const generations=new Set(matches.map(t=>t.runnerGeneration||1));
        assert(identities.size<=1&&journals.size<=1&&generations.size<=1,409,'TOPOLOGY_AMBIGUOUS','Gli alias della stessa macchina non condividono identità, journal e generazione. Allineali prima della preparazione.');
        const journalDirectory=[...journals][0]||path.posix.join(probe.home,'.local/share/yed1z-runner');
        assert(matches.length>0||probe.journals.length===0,409,'JOURNAL_UNREGISTERED','Trovato un journal non associato ai target registrati. Importa la configurazione del controller esistente; non verrà creato un dominio parallelo.');
        assert(probe.journals.every(j=>j===journalDirectory),409,'JOURNAL_AMBIGUOUS','Trovati journal differenti sul nodo: verifica il dominio di esecuzione prima della preparazione.');
        const runnerDigest=hash(bundle),targetId='ssh_'+hash(JSON.stringify([alias,probe.machineIdentity,probe.rootPath,runnerDigest,journalDirectory,[...generations][0]||1,[...identities][0]||probe.machineIdentity])).slice(0,24),nodeId=matches[0]?.nodeId||'server_'+hash(probe.machineIdentity).slice(0,16),base=path.posix.join(probe.home,'.local/share/yed1z-runner');
        const target:ExecutionTarget={id:targetId,nodeId,kind:'ssh',workspaceRoot:probe.rootPath,workspaceSubdirectoriesOnly:true,sshHost:alias,remoteNode:probe.nodePath,
            remoteRunner:path.posix.join(base,'installs',runnerDigest,'runner.mjs'),resourceMachineId:[...identities][0]||probe.machineIdentity,runnerStateDirectory:journalDirectory,runnerGeneration:[...generations][0]||1,commands:[],...(known?.sshPort?{sshPort:known.sshPort}:{})};
        if(previous) {
            const saved=this.store.require<DurableTarget>(targetKind,'target:'+previous.id);
            const pinned=saved.machineIdentity ?? this.store.all<ProvisionRecord>(recordKind)
                .find(item=>item.status==='installed' && item.target.id===previous.id)?.machineIdentity ??
                previous.resourceMachineId;
            assert(pinned===probe.machineIdentity && matches.includes(previous) && previous.nodeId===target.nodeId && previous.resourceMachineId===target.resourceMachineId &&
                previous.workspaceRoot===target.workspaceRoot && previous.sshPort===target.sshPort &&
                previous.runnerGeneration===target.runnerGeneration && previous.runnerStateDirectory===target.runnerStateDirectory,
                409,'TOPOLOGY_CHANGED','Il nodo, la root o il journal non coincidono con il server registrato.');
            const policy=this.config.serverInfrastructure![server.id].policy;
            infrastructurePolicyDigest(policy);
            Object.assign(target,structuredClone(previous),{remoteRunner:target.remoteRunner,remoteNode:target.remoteNode,
                infrastructure:structuredClone(policy),infrastructureServerId:server.id});
            delete target.remoteConfig;
        }
        const nodeTarget={...target,kind:'local' as const};delete nodeTarget.remoteNode;delete nodeTarget.remoteRunner;delete nodeTarget.sshHost;delete nodeTarget.sshPort;
        const configBytes=JSON.stringify({stateDirectory:journalDirectory,targets:[nodeTarget]})+'\n',configDigest=hash(configBytes);
        target.remoteConfig=path.posix.join(base,'targets',target.id,configDigest+'.json');
        const record:ProvisionRecord={id:id('provision'),ownerId:user.id,serverId:server.id,serverVersion:server.version,sshAlias:alias,rootPath:probe.rootPath,nodeVersion:probe.nodeVersion,machineIdentity:probe.machineIdentity,
            nodeId,journalDirectory,runnerDigest,reusesExistingJournal:matches.length>0,expiresAt:new Date(Date.now()+300000).toISOString(),diagnostics:['Installazione del runner senza sudo; nessuna modifica alle configurazioni o alle ricevute esistenti.','Le ricette di comando si configurano separatamente; nessuna shell arbitraria viene abilitata.'],
            home:probe.home,target,node:this.config.nodes.find(n=>n.id===nodeId)||{id:nodeId,label:alias,kind:'server',host:alias,capabilities:['execution','ssh']},configDigest,configSnapshot:hash(JSON.stringify(this.config.targets)),existingJournal:probe.journals.includes(journalDirectory),journalIdentity:probe.journalIdentities?.[journalDirectory],status:'preview'};
        if(refresh) {
            record.refresh=true;
            if(peer) {
                record.peerUid=probe.peerUid;
                const observation=sameMachine.find(item=>item.target===previous)?.observed;
                assert(observation,409,'TOPOLOGY_UNVERIFIED','Runner esistente non verificato.');
                this.assertPeerRefresh(server.id,previous,record,observation);
            }
            this.assertRefresh(record,server);
            const policy=target.infrastructure!;
            const services=Object.entries(policy.services??{});
            record.diagnostics.push('Diagnostica amministratore attiva. RPC registrati '+Object.keys(policy.rpc??{}).length+
                ', file pubblicati '+Object.keys(policy.files??{}).length+', utenti delegati '+Object.keys(policy.readers??{}).length+'.',
                'Servizi riavviabili su richiesta esplicita · '+(services.filter(([,s])=>s.restart).map(([id,s])=>id+(s.automatic?' (Auto)':' (conferma)')).join(', ')||'nessuno')+'.',
                'SHA-256 configurazione · '+configDigest);
        }
        for(const old of this.store.all<ProvisionRecord>(recordKind).filter(p=>p.ownerId===user.id&&p.status==='preview'&&(p.serverId===server.id||Date.parse(p.expiresAt)<Date.now())))this.store.remove(recordKind,old.id);
        this.store.put(recordKind,record);return this.public(record);
    }
    private public(record:ProvisionRecord):ServerProvisionPreview {const {id,serverId,sshAlias,rootPath,nodeVersion,machineIdentity,nodeId,journalDirectory,runnerDigest,reusesExistingJournal,expiresAt,diagnostics}=record;return{id,serverId,sshAlias,rootPath,nodeVersion,machineIdentity,nodeId,journalDirectory,runnerDigest,reusesExistingJournal,expiresAt,diagnostics};}
    async install(user:User,server:Pick<WorkbenchServer,'id'|'version'|'targetId'>,previewId:string,signal=AbortSignal.timeout(90000),assertCurrent:()=>void=()=>{}):Promise<ExecutionTarget> {
        this.admin(user);const record=this.store.require<ProvisionRecord>(recordKind,previewId);
        assertCurrent();
        if(record.status==='installed'&&record.ownerId===user.id&&record.serverId===server.id&&(server.targetId===record.target.id||server.version===record.serverVersion)){
            const current=this.config.targets.find(t=>t.id===record.target.id);
            assert(current && current.remoteConfig===record.target.remoteConfig && current.remoteRunner===record.target.remoteRunner,409,'TOPOLOGY_CHANGED','Installazione superata.');
            return current;
        }
        assert(record.ownerId===user.id&&record.serverId===server.id&&record.serverVersion===server.version&&Date.parse(record.expiresAt)>Date.now(),409,'PROVISION_EXPIRED','Anteprima scaduta o server modificato: ripeti la verifica.');
        assert(hash(JSON.stringify(this.config.targets))===record.configSnapshot,409,'TOPOLOGY_CHANGED','La topologia è cambiata dopo l’anteprima.');
        assert((await this.aliases(user)).aliases.some(a=>a.alias===record.sshAlias),409,'SSH_ALIAS_NOT_CONFIGURED','Alias SSH non più configurato.');
        const bundle=await this.bundle();assert(hash(bundle)===record.runnerDigest,409,'RUNNER_CHANGED','Il bundle runner è cambiato: ripeti l’anteprima.');
        const peer=record.machineIdentity===await machineFingerprint();
        const installed=this.config.targets.find(t=>t.id===server.targetId);
        if(peer || record.peerUid!==undefined) {
            assert(peer && record.refresh && record.existingJournal && installed?.id===record.target.id &&
                record.target.remoteNode===installed.remoteNode && record.target.runnerGeneration===installed.runnerGeneration &&
                record.journalDirectory===installed.runnerStateDirectory,409,'LOCAL_ALIAS','Verifica di nuovo il runner già installato.');
            this.assertPeerRefresh(server.id,installed,record);
        }
        const target={...record.target,kind:'local' as const};delete target.remoteNode;delete target.remoteRunner;delete target.remoteConfig;delete target.sshHost;delete target.sshPort;
        this.admin(user);assertCurrent();this.assertRefresh(record,server);record.status='installing';this.store.put(recordKind,record);
        try{
            const receipt=await this.transport(record.sshAlias,record.target.remoteNode!,SERVER_INSTALL_PROGRAM,{peerUid:record.peerUid,home:record.home,machineIdentity:record.machineIdentity,rootPath:record.rootPath,bundle:bundle.toString('base64'),runnerDigest:record.runnerDigest,runnerPath:record.target.remoteRunner,configPath:record.target.remoteConfig,configDigest:record.configDigest,journalDirectory:record.journalDirectory,target,existingJournal:record.existingJournal,journalIdentity:record.journalIdentity,reusesExistingJournal:record.reusesExistingJournal},signal,record.target.sshPort) as {runnerDigest:string;configDigest:string;machineIdentity:string};
            this.admin(user);assertCurrent();assert(receipt.runnerDigest===record.runnerDigest&&receipt.configDigest===record.configDigest&&receipt.machineIdentity===record.machineIdentity,502,'PROVISION_RECEIPT','La ricevuta di installazione non coincide con i byte approvati.');
            const check=await this.attest({target:record.target,workspace:'.',operation:{kind:'attest-workspace'},signal,approve:async()=>false});
            assert(check.ok&&(check.data as ServerAttestation).machineIdentity===record.machineIdentity&&(check.data as ServerAttestation).path===record.rootPath,502,'RUNNER_ATTESTATION','Il nuovo runner non ha attestato macchina e root: il target non è attivato.');
            this.admin(user);assertCurrent();assert(hash(JSON.stringify(this.config.targets))===record.configSnapshot,409,'TOPOLOGY_CHANGED','La topologia è cambiata durante l’installazione. I file restano inattivi.');
            if(peer)this.assertPeerRefresh(server.id,installed,record,check.data as ServerAttestation);
            const previous=this.store.get<DurableTarget>(targetKind,'target:'+record.target.id);
            const durable:DurableTarget={id:'target:'+record.target.id,schema:1,target:record.target,node:record.node,nodeCreated:previous?.nodeCreated??!this.config.nodes.some(node=>node.id===record.node.id),runnerDigest:record.runnerDigest,machineIdentity:record.machineIdentity,createdAt:now()};
            const existing=this.config.targets.find(t=>t.id===record.target.id);
            assert(existing||this.config.targets.length<200,413,'TARGET_LIMIT','Limite di 200 target registrati raggiunto.');
            this.assertRefresh(record,server);
            assert(!existing||record.refresh||hash(JSON.stringify(existing))===hash(JSON.stringify(record.target)),409,'TARGET_CONFLICT','Il target registrato ha una configurazione diversa.');
            this.store.transaction(()=>{this.store.put(targetKind,durable);record.status='installed';this.store.put(recordKind,record);});this.activate(durable,record.refresh);return record.target;
        }catch(error){record.status='failed';this.store.put(recordKind,record);throw error;}
    }
}
