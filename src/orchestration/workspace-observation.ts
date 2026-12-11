import path from 'node:path';
import type { Conversation, Evidence, Project, Run } from '../contracts.ts';
import { repeatsWorkspaceList, requestsNextWorkspacePage, workspaceLookup, type WorkspaceLookup } from '../shared/workspace-lookup.ts';
import type { Store } from '../store.ts';
import { assert } from '../util.ts';
import type { WorkspaceFileObservation } from '../workbench-types.ts';

export function conversationLookup(store:Store, project:Project, thread:Conversation, goal:string):WorkspaceLookup|undefined {
    if (!project.serverConversationHome || !project.serverId) return;
    const nextPage = requestsNextWorkspacePage(goal);
    if (!nextPage && !repeatsWorkspaceList(goal)) return workspaceLookup(goal);
    const previousId = thread.messages.findLast(message=>message.role==='user')?.runId;
    const previous = previousId && store.get<Run>('run',previousId);
    if (!previous || !previous.spec || previous.ownerId!==thread.ownerId || previous.conversationId!==thread.id || previous.projectId!==project.id) return;
    const previousLookup = previous.spec.workspaceLookup ?? workspaceLookup(previous.goal);
    if (previousLookup?.kind!=='list') return;
    assert(previous.spec.serverId===project.serverId &&
        JSON.stringify(previous.spec.serverDirectory)===JSON.stringify(project.serverDirectory) &&
        JSON.stringify(previous.spec.serverScope)===JSON.stringify(thread.serverScope),
        409,'WORKSPACE_CHANGED','La destinazione è cambiata. Chiedi un nuovo elenco nella cartella attuale.');
    const {directory} = previousLookup;
    if (!nextPage) return {kind:'list',directory};
    const ids = previous.tasks.flatMap(task=>task.evidenceIds);
    const proof = ids.map(id=>store.get<Evidence>('evidence',id)).find(record=>record?.runId===previous.id &&
        record.projectId===project.id && record.ok && record.title==='list_files');
    const page = proof?.details?.workspaceObservation as WorkspaceFileObservation|undefined;
    assert(page?.kind==='list_files' && page.serverId===project.serverId && page.targetId===project.targetId &&
        page.directory===directory && typeof page.nextCursor==='string',409,'WORKSPACE_PAGE','Nessuna pagina successiva registrata per questo elenco.');
    return {kind:'list',directory,cursor:page.nextCursor};
}

function displayPath(value:string): string {
    return '`' + value.replace(/[`\p{Cc}\p{Cf}]/gu, character =>
        '\\u{' + character.codePointAt(0)!.toString(16) + '}') + '`';
}

export function workspaceObservationAnswer(result:WorkspaceFileObservation, serverLabel:string|undefined, continued:boolean):string {
    const location = displayPath(path.posix.resolve(result.workspacePath,result.directory)) + ' su ' + displayPath(serverLabel || result.targetId);
    const lines = [result.kind === 'find_files'
        ? 'Ricerca per nome di ' + displayPath(result.query ?? '') + ' in ' + location + '.'
        : 'Contenuto della cartella ' + location + '.'];
    if (result.entries.length)
        lines.push(result.entries.map(entry => '- ' + displayPath(entry.path + (entry.kind === 'directory' ? '/' : ''))).join('\n'));
    else lines.push('Nessuna voce visibile in questo risultato.');
    if (result.nextCursor) lines.push('Risultato parziale. Chiedi «pagina successiva» per continuare.');
    else if (continued) lines.push('Ultima pagina dell’elenco.' + (result.omitted ? ' Alcune voci sono filtrate.' : ''));
    else if (!result.complete) lines.push('Risultato parziale. La ricerca o la visibilità delle voci è limitata.');
    return lines.join('\n\n');
}

/** Display only bytes represented by the runner's bounded, numbered read. */
export function workspaceReadAnswer(file:string, workspace:string, server:string, output:string, data:unknown, partialSearch=false):string {
    const read = data as {firstLine?:number;lastLine?:number;totalLines?:number;completeLines?:boolean};
    const excerpt = output.slice(0,64000);
    const fence = '`'.repeat(Math.max(3, ...[...excerpt.matchAll(/`+/gu)].map(match=>match[0].length+1)));
    const partial = excerpt.length !== output.length || !read?.completeLines || read.firstLine !== 1 || read.lastLine !== read.totalLines;
    return 'Lettura verificata di ' + displayPath(path.posix.resolve(workspace,file)) + ' su ' + displayPath(server) + '.\n\n' +
        fence + 'text\n' + excerpt + '\n' + fence +
        (partial ? '\n\nContenuto parziale. Le righe e il limite sono indicati nella ricevuta.' : '') +
        (partialSearch ? '\n\nLa ricerca per nome ha coperto una parte dell’albero. Questo contenuto proviene dal percorso indicato.' : '');
}
