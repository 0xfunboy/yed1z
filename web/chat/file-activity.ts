import { appendField } from './section-heading.ts';
import { fileReference, fileLink } from './file-links.ts';
import type { Evidence, Run, RunOperation } from '../../src/contracts.ts';
import { previewMime } from '../../src/shared/preview-media.ts';
import type { ViewControls } from '../ui/controls.ts';
import { diffView } from './diff-view.ts';
import { evidenceOnExpand, type TraceAccess } from './turn-activity.ts';

type Controls = Pick<ViewControls, 'document' | 'el' | 'button' | 'time'>;
type FileKind = 'created' | 'modified' | 'deleted' | 'candidate';
interface Observation { path: string; kind: FileKind; operation?: RunOperation; evidenceId?: string; task?: string; }

/** Older coordinators kept the before/after hashes only in the evidence record. */
function legacyChanges(evidence?: Evidence): Array<{path: string; kind: FileKind}> {
    const changes = evidence?.details?.fileChanges;
    if (!evidence?.ok || !Array.isArray(changes)) return [];
    return changes.flatMap(change => {
        if (!change || typeof change.path !== 'string' || (change.sha256 !== null && typeof change.sha256 !== 'string') || change.beforeSha256 === change.sha256) return [];
        if (change.beforeSha256 !== null && typeof change.beforeSha256 !== 'string') return [];
        return [{path: change.path, kind: change.beforeSha256 === null ? 'created' : change.sha256 === null ? 'deleted' : 'modified'}];
    });
}

function pauseOnClose(details: HTMLDetailsElement) {
    details.addEventListener('toggle', () => {
        if (!details.open) for (const player of details.querySelectorAll<HTMLMediaElement>('video,audio'))
            if (!player.paused) player.pause();
    });
}

export function fileActivity(run: Run, evidence: readonly Evidence[], access: TraceAccess, ui: Controls): HTMLElement | undefined {
    const en = ui.document.documentElement.lang === 'en';
    const observations: Observation[] = [];
    const tasks = new Map(run.tasks.map(task => [task.id, task.label]));
    const paths = new Set<string>();
    const legacy = new Map(evidence.filter(item => item.runId === run.id && typeof item.details?.operationId === 'string')
        .map(item => [item.details!.operationId as string, item]));
    let truncated = false;
    for (const operation of run.operations ?? []) {
        const receipt = legacy.get(operation.id);
        const exact = receipt?.taskId === operation.taskId && (!operation.evidenceId || receipt.id === operation.evidenceId) ? receipt : undefined;
        const changes = operation.fileChanges ?? legacyChanges(exact);
        truncated ||= !!operation.fileChangesTruncated;
        for (const change of changes) {
            paths.add(change.path);
            observations.push({...change, operation, evidenceId: operation.evidenceId ?? exact?.id, task: tasks.get(operation.taskId)});
        }
    }
    const candidates = new Map<string, string>();
    for (const workspace of [run.worktree, ...run.tasks.map(task => task.worktree)]) {
        if (workspace?.reviewArtifactId) candidates.set(workspace.reviewArtifactId, workspace.candidateCommit?.slice(0,12) ?? '');
        for (const path of workspace?.changedFiles ?? []) {
            if (paths.has(path)) continue;
            paths.add(path);
            observations.push({path,kind:'candidate'});
        }
    }
    if (!observations.length && !candidates.size) return;
    const panel = ui.el('details', 'turn-files');
    panel.dataset.traceKey = 'files';
    pauseOnClose(panel);
    const heading = ui.el('summary', '', en ? 'Changed files' : 'File interessati');
    if (paths.size) appendField(heading, ui.el('span', 'turn-file-count', `${paths.size}${truncated ? '+' : ''}`));
    panel.append(heading);
    const labels: Record<FileKind, string> = en
        ? {created:'Created',modified:'Modified',deleted:'Deleted',candidate:'Git diff'}
        : {created:'Creato',modified:'Modificato',deleted:'Eliminato',candidate:'Diff Git'};
    function file(change: Observation): HTMLElement {
        const {operation, evidenceId} = change;
        const line = ui.el('span', 'turn-file-line');
        line.append(ui.el('code', 'turn-file-path', change.path), ui.el('span', `turn-file-kind ${change.kind}`, labels[change.kind]));
        const ref = access.links && operation && change.kind !== 'deleted' && fileReference(change.path,access.links.root,'record');
        if (ref && access.links) {
            const open = fileLink(ui.document,access.links,ref);
            open.textContent = en ? 'Open file' : 'Apri file';
            open.setAttribute('aria-label',open.title);
            line.append(open);
        }
        if (run.mode === 'mission' && change.task) line.append(ui.el('small','turn-file-task',change.task));
        if (!operation || !evidenceId) return line;
        const row = ui.el('details', 'turn-file-diff');
        row.dataset.traceKey = JSON.stringify(['file',operation.id,change.path]);
        const media = previewMime(change.path);
        if (media) pauseOnClose(row);
        const summary = ui.el('summary'); summary.append(line); row.append(summary);
        evidenceOnExpand(row, evidenceId, run.id, operation.taskId, access.readEvidence, ui, (proof, body) => {
            const records = proof.details?.execution;
            const patch = Array.isArray(records) ? records.find(record => record?.patch?.path === change.path)?.patch : undefined;
            if (typeof patch?.text !== 'string' || !patch.text) {
                if (media) {
                    if (change.kind === 'deleted') body.append(ui.el('small','fine-print',en ? 'File deleted.' : 'File eliminato.'));
                    else if (access.previewFile) body.append(access.previewFile(operation,proof,change.path));
                    else body.append(ui.el('small','fine-print',en ? 'Preview unavailable for this version.' : 'Anteprima non disponibile per questa versione.'));
                    return;
                }
                body.append(ui.el('small','fine-print', en ? 'File change recorded without a diff preview.' : 'Modifica registrata senza anteprima del diff.'));
                return;
            }
            body.append(diffView(ui.document,patch.text,access.askAboutDiff && ((first,last)=>access.askAboutDiff!({evidenceId:proof.id,path:change.path,first,last}))));
            if (patch.truncated) body.append(ui.el('small','fine-print',en ? 'Recorded diff preview is truncated.' : 'Anteprima del diff troncata.'));
        });
        return row;
    }
    for (const change of observations) panel.append(file(change));
    if (truncated) panel.append(ui.el('small','fine-print',en ? 'Partial list from the execution receipt.' : 'Elenco parziale dalla ricevuta di esecuzione.'));
    for (const [id, commit] of candidates) panel.append(ui.button([en ? 'Open candidate diff' : 'Apri diff del candidato', commit].filter(Boolean).join(' · '),
        () => access.openArtifact(id,true), {className:'button small subtle',icon:'code'}));
    return panel;
}
