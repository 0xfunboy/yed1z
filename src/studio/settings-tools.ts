import { coordinatorDownloads, downloadTool } from '../execution/download.ts';
import type { MediaType, SettingsTool, User } from '../contracts.ts';
import { agentCommandRecipes, toolDefinitions } from '../execution/index.ts';
import { infrastructureReads, resourceNames, type InfrastructureTool } from '../execution/infrastructure-policy.ts';
import type { ExecutionTarget, ToolDefinition } from '../execution/types.ts';
import { consultAgentsTool } from '../orchestration/consult-agents.ts';
import { consultationTools } from '../orchestration/chat-consultation.ts';
import { mediaTools } from '../orchestration/chat-media.ts';
import { modelListTool } from '../orchestration/chat-models.ts';
import { exportAssetTool } from '../orchestration/export-asset.ts';
import { reviewEvidenceTool } from '../orchestration/review-context.ts';
import { searchWebTool, webSourceTool } from '../orchestration/route-web-research.ts';
import { teamToolDefinitions } from '../orchestration/team-runtime.ts';
import { assetTool } from './assets.ts';
import { studioFileTool, studioMcpTools } from './gateway.ts';

/** Discover built-in contracts without creating a turn or probing any host.
 * Only visible targets are supplied. Never return schemas, defaults, command
 * recipes, resource aliases or per-target values to the settings page. */
export function settingsTools(user: Pick<User,'id'|'role'>, media: readonly {modelId:string; types:MediaType[]}[], targets: readonly ExecutionTarget[], inventory?:ToolDefinition): SettingsTool[] {
    if (user.id === 'guest' || user.role === 'viewer') return [];
    const result = new Map<string, SettingsTool>();
    const add = (kind: SettingsTool['kind'], definitions: readonly ToolDefinition[]) => {
        for (const {name, parameters} of definitions) {
            // Some names have different contracts in chat and in a mission.
            // Within one group only mark fields common to all variants as required.
            const key = kind + '/' + name, prior = result.get(key);
            const fields = new Set([...(prior?.required ?? []), ...(prior?.optional ?? []), ...Object.keys(parameters.properties ?? {})]);
            const required = Array.isArray(parameters.required) ? parameters.required : [];
            const always = [...fields].filter(field => required.includes(field) && (!prior || prior.required.includes(field)));
            result.set(key, {kind, name, required: always, optional: [...fields].filter(field => !always.includes(field))});
        }
    };
    const operator = user.role === 'admin' || user.role === 'operator';
    add('mcp', studioMcpTools);
    if (operator) add('studio', [studioFileTool]);
    add('models', [modelListTool, consultAgentsTool, ...consultationTools]);
    if (operator && inventory) add('models',[inventory]);
    if (media.length) {
        const models = media.map(({modelId, types}) => ({id:modelId, types}));
        // Include conditional argument names for chats with attached inputs.
        const inputs = models.some(({types}) => types.some(type => ['image.edit','mesh.from_image','video.generate'].includes(type)));
        add('media', [...mediaTools(models, undefined, inputs ? ['schema'] : [], operator), assetTool]);
        if (operator) add('media', [exportAssetTool]);
    }
    const commands = operator ? targets.flatMap(target => agentCommandRecipes(target)).slice(0, 1) : [];
    // Same contract-only construction as harness-format. No execution target
    // is registered. Both project and server-folder variants are represented.
    const schema = {id:'schema', kind:'local', nodeId:'schema', workspaceRoot:'.', commandSandbox:'linux-bwrap-v1', commands} as const;
    for (const folder of [false, true]) add('workspace', toolDefinitions(schema, !operator, folder, true, false, operator));
    if (operator && targets.some(t=>coordinatorDownloads(t) || t.kind==='ssh' && t.workspaceDownloadHosts?.length)) add('workspace',[downloadTool]);
    add('workspace', [reviewEvidenceTool]);
    add('web', [searchWebTool, ...webSourceTool(undefined)]);
    const infrastructure = new Map<InfrastructureTool, SettingsTool>();
    for (const target of targets) {
        const policy = target.infrastructure;
        if (!policy || target.kind === 'editor') continue;
        const reads = user.role === 'admin' ? infrastructureReads :
            policy.readers && Object.hasOwn(policy.readers, user.id) ? policy.readers[user.id] ?? [] : [];
        const names: InfrastructureTool[] = [...reads];
        if (target.kind === 'ssh' && user.role === 'admin') names.push('service_restart');
        for (const name of names) {
            const aliases = resourceNames(policy, name);
            if (!aliases || aliases.length) infrastructure.set(name,
                {kind:'infrastructure', name, required: aliases ? ['resource'] : [], optional: []});
        }
    }
    if (operator) add('team', teamToolDefinitions(true));
    return [...result.values(), ...infrastructure.values()];
}
