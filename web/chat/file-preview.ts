import type { Evidence, MediaFile, MediaJob, Run, RunOperation, WorkspaceFile } from '../../src/contracts.ts';
import { MAX_PREVIEW_BYTES } from '../../src/shared/explorer-image.ts';
import { previewDigest } from '../../src/shared/preview-query.ts';
import { previewMime } from '../../src/shared/preview-media.ts';
import type { ClientApi } from '../api.ts';
import { isMediaFile, isMediaManifest, isMediaPreview } from '../download.ts';
import type { ViewControls } from '../ui/controls.ts';
import { mediaThumbnail, onPreviewVisible } from './image-preview.ts';
import { mediaPlayer, readMediaPreview } from './media-output.ts';
import { meshThumbnail } from './mesh-preview.ts';

interface Source {
  file: MediaFile;
  modelId?: string;
  downloadOnly?: boolean;
  read(): Promise<string>;
  download?: () => Promise<void>;
}

/** Resolve by receipt, never by prompt, basename, position in the chat or most
 * recent job. An export can reference a result from an earlier turn. */
export async function changedFileSource(api: ClientApi, run: Run, operation: RunOperation,
    proof: Evidence, path: string): Promise<Source | undefined> {
  const mime = previewMime(path);
  const details = proof.details;
  if (!mime || !details || proof.projectId !== run.projectId || proof.runId !== run.id ||
      proof.taskId !== operation.taskId || details.operationId !== operation.id ||
      (operation.evidenceId && proof.id !== operation.evidenceId) ||
      !Array.isArray(details.fileChanges) || !path || path.split('/').some(part =>
        !part || part === '.' || part === '..' || /[:\\\p{Cc}]/u.test(part))) return;
  const changes = details.fileChanges.filter(change => change?.path === path);
  const sha256 = changes[0]?.sha256;
  if (changes.length !== 1 || !previewDigest(sha256)) return;
  const name = path.split('/').at(-1)!;
  if (details.mediaJobId !== undefined) {
    if (!proof.ok || proof.title !== 'export_asset' || typeof details.mediaJobId !== 'string' ||
        (details.requestedPath !== undefined && details.requestedPath !== path)) return;
    const base = '/api/media/' + details.mediaJobId;
    if (!isMediaManifest(base)) return;
    const job = await api.request<MediaJob>('GET',base);
    if (job?.job_id !== details.mediaJobId || job.conversationId !== run.conversationId ||
        job.status !== 'succeeded' || !Array.isArray(job.outputs)) return;
    const index = details.outputIndex ?? (job.outputs.length === 1 ? 0 : undefined);
    if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0) return;
    const output = job.outputs[index];
    if (!output || output.sha256 !== sha256 || output.mime !== mime || previewMime(output.name) !== mime ||
        !Number.isSafeInteger(output.bytes) || output.bytes < 1 ||
        !isMediaFile(base + '/files/' + output.name)) return;
    return {
      file:{...output,name}, modelId:job.model.id, downloadOnly:!isMediaPreview(base + '/preview/' + output.name),
      read:() => readMediaPreview(api,base,output),
      download:api.downloadFile ? () => api.downloadFile!(base + '/files/' + output.name,output.name) : undefined,
    };
  }

  // A command may have written a screenshot, audio file or mesh without a
  // generation job. Return only the exact bytes observed at the end of the command.
  const spec = run.spec;
  if (!spec || run.worktree || run.tasks.find(task => task.id === operation.taskId)?.worktree) return;
  let workspace: WorkspaceFile | undefined;
  if (spec.editorWorkspace) {
    const target = {userId:run.ownerId,conversationId:run.conversationId,path:spec.editorWorkspace.path};
    workspace = await api.desktopPreview?.(target,path,sha256);
  } else {
    const scope = spec.serverScope;
    const endpoint = scope ? '/api/workbench/servers/' + encodeURIComponent(scope.serverId)
      : '/api/projects/' + encodeURIComponent(run.projectId);
    const requested = scope ? scope.path.replace(/\/$/,'') + '/' + path : path;
    workspace = await api.request<WorkspaceFile>('GET',endpoint + '/file?path=' + encodeURIComponent(requested) + '&previewSha256=' + sha256);
  }
  if (!workspace || workspace.sha256 !== sha256 || workspace.mediaMime !== mime ||
      !Number.isSafeInteger(workspace.bytes) || workspace.bytes < 1) return;
  return {file:{name,sha256,mime,bytes:workspace.bytes},read:async () => workspace.content};
}

export function changedFilePreview(api: ClientApi, ui: ViewControls, run: Run, operation: RunOperation,
    proof: Evidence, path: string) {
  const en = ui.document.documentElement.lang === 'en';
  const box = ui.el('div','turn-file-preview');
  const status = ui.el('small','fine-print',en ? 'Loading preview…' : 'Caricamento anteprima…');
  status.setAttribute('role','status');
  box.append(status);
  const unavailable = en ? 'Preview unavailable for this version.' : 'Anteprima non disponibile per questa versione.';
  async function load() {
    try {
      const source = await changedFileSource(api,run,operation,proof,path);
      if (!box.isConnected) return;
      if (!source) { status.textContent = unavailable; return; }
      const {file,read,download} = source;
      if (file.bytes > MAX_PREVIEW_BYTES || source.downloadOnly) {
        status.textContent = file.bytes > MAX_PREVIEW_BYTES ?
          (en ? 'This file exceeds the 8 MiB preview limit.' : 'Il file supera il limite di 8 MiB per l’anteprima.') : unavailable;
      } else if (file.mime.startsWith('image/')) {
        box.replaceChildren(mediaThumbnail(file.name,file.bytes,read,download,ui,file.mime));
        return;
      } else if (file.mime === 'model/gltf-binary') {
        box.replaceChildren(meshThumbnail(file.name,file.bytes,read,ui,source.modelId ?? ''));
      } else {
        box.replaceChildren(mediaPlayer(ui,file,read,unavailable));
      }
      if (download) box.append(ui.button(en ? 'Download' : 'Scarica',download,{className:'button small subtle',icon:'download'}));
    } catch {
      if (!box.isConnected) return;
      status.textContent = unavailable;
      box.replaceChildren(status,ui.button(en ? 'Retry' : 'Riprova',() => {
        status.textContent = en ? 'Loading preview…' : 'Caricamento anteprima…';
        box.replaceChildren(status);
        return load();
      },{className:'button small subtle',icon:'refresh'}));
    }
  }
  onPreviewVisible(box,load);
  return box;
}
