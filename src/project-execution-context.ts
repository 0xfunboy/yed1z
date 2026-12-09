import path from 'node:path';
import type { Config } from './config.ts';
import type { Project, ProjectExecutionContext, SshInspection } from './contracts.ts';
import { agentCommandRecipes } from './execution/index.ts';

/** Project ACLs must be checked by the caller. Never expose argv, runner paths,
 * credentials or user-supplied editor metadata as execution authority. */
export function projectExecutionContext(config: Config, project: Project, inspection?: SshInspection): ProjectExecutionContext {
    const context: ProjectExecutionContext = { projectId: project.id, configured: false, commands: [], deployments: [] };
    if (project.editorFolder && !project.targetId) return {
        ...context, configured:true, directory:project.editorFolder.path, relativeDirectory:'.',
        target:{id:'editor:'+project.id,nodeId:'editor',label:project.editorFolder.host,kind:'editor'},
    };
    const target = config.targets.find(item => item.id === project.targetId);
    if (!target) return context;
    const node = config.nodes.find(item => item.id === target.nodeId);
    context.target = { id: target.id, nodeId: target.nodeId, label: node?.label ?? target.id,
        kind: target.kind, host: target.kind === 'ssh' ? target.sshHost : node?.host };
    const paths = target.kind === 'ssh' ? path.posix : path;
    const relative = project.workspace || '.';
    if (!paths.isAbsolute(target.workspaceRoot) || paths.isAbsolute(relative) || relative.includes('\0')) return context;
    const directory = paths.resolve(target.workspaceRoot, relative), within = paths.relative(target.workspaceRoot, directory);
    if (within === '..' || within.startsWith('..' + paths.sep)) return context;
    context.configured = true;
    context.directory = directory;
    context.relativeDirectory = relative;
    context.commands = agentCommandRecipes(target)
        .map(command => ({ id: command.id, label: command.label, verification: command.verification === true }));
    context.deployments = (target.deployments ?? []).map(recipe => ({ id: recipe.id, label: recipe.label }));
    if (target.kind === 'ssh' && inspection?.targetId === target.id) context.inspection = inspection;
    return context;
}
