import type { MediaJob, MediaModel, MediaType } from '../../src/contracts.ts';
import { canonicalBase64Bytes } from '../../src/shared/attachment-formats.ts';
import { ApiError, type ClientApi } from '../api.ts';
import { isMediaFile, isMediaManifest, isMediaPreview } from '../download.ts';
import type { ViewControls } from '../ui/controls.ts';
import { mediaThumbnail, onPreviewVisible } from './image-preview.ts';
import { meshThumbnail } from './mesh-preview.ts';

export interface MediaSnapshot { models: MediaModel[]; jobs: MediaJob[] }

const types: Record<MediaType, [string,string]> = {
  'image.generate': ['Generazione immagini', 'Image generation'],
  'image.edit': ['Modifica immagini', 'Image editing'],
  'image.texture': ['Texture ripetibili', 'Seamless textures'],
  'mesh.from_image': ['Modelli 3D da immagini', '3D models from images'],
  'rig.auto': ['Rigging automatico', 'Automatic rigging'],
  'video.generate': ['Generazione video', 'Video generation'],
};

export const mediaTitle = (english: boolean) => english ? 'Local media models' : 'Multimediali locali';

export function mediaChoices(models: MediaModel[], words: string[], english: boolean) {
  return models.filter(model => {
    const terms = [model.name, model.id, model.license, model.node, model.description, model.procedural ? 'CPU procedurale procedural' : '',
      'locale local', ...model.types, mediaTitle(english),
      ...model.types.flatMap(type => types[type])].join(' ').toLocaleLowerCase();
    return words.every(word => terms.includes(word));
  });
}

export function mediaDetails(model: MediaModel, english: boolean, indicateBusy = true) {
  return [model.procedural ? (english ? 'Procedural CPU tool' : 'Strumento procedurale CPU') : '',
    model.types.map(type => types[type][Number(english)]).join(', '), model.description, model.node, model.license,
    model.vram_mb ? (english ? 'Estimated VRAM ' : 'VRAM stimata ') + model.vram_mb + ' MiB' : '',
    indicateBusy && model.busy ? (english ? 'Busy' : 'Occupato') : '',
    model.queue ? model.queue + (english ? ' queued' : ' in coda') : ''].filter(Boolean).join(' · ');
}

export const activeMedia = (job: MediaJob) => job.status === 'running' || job.status === 'queued';

/** The owner-scoped job list is the only source of preview and download URLs.
 * Stable keys keep an open result mounted while the model continues working. */
export interface StepMedia {
  actionId?: string;
  id: string;
  name: string;
  prompt: string;
  key: string;
  render(embedded?: boolean): HTMLElement;
}

export function mediaRevision(job: MediaJob, english: boolean, reuse: boolean, save: boolean) {
  // A queue position or progress tick updates the mounted DOM in place.
  return JSON.stringify([activeMedia(job) ? {...job,position:undefined,progress:job.progress!=null} : job,english,reuse,save]);
}

export function mediaState(job: MediaJob, english: boolean) {
  switch (job.status) {
    case 'queued': return (english ? 'Queued' : 'In coda') + (job.position == null ? '' : (english ? ' · position ' : ' · posizione ') + job.position);
    case 'running': return (english ? 'Running' : 'In corso') + (job.progress == null ? '' : ' · ' + job.progress + '%');
    case 'succeeded': return english ? 'Completed' : 'Completato';
    case 'cancelled': return english ? 'Cancelled' : 'Annullato';
    case 'failed': return english ? 'Failed' : 'Errore';
  }
}

export function mediaJobPath(job: MediaJob) {
  const path = '/api/media/' + job.job_id;
  if (!isMediaManifest(path)) throw new Error('ID non valido');
  return path;
}

/** A progress tick must not steal focus or interrupt a pending cancellation. */
export function updateMediaProgress(card: HTMLElement, job: MediaJob, english: boolean) {
  const status = card.querySelector('.media-state');
  const label = mediaState(job,english);
  if (status && status.textContent !== label) status.textContent = label;
  const progress = card.querySelector('progress');
  if (progress && job.progress != null && progress.value !== job.progress) progress.value = job.progress;
}

/** Preserve a job card across stream updates and bind every action to that job.
 * No URL, filename or download instruction is read from model-generated text. */
export function mediaCard(job: MediaJob, ui: ViewControls, api: ClientApi, actions: {
  refresh(): void;
  embedded?: boolean;
  reuse?(job: MediaJob): void;
  save?(path: string): Promise<void>;
}) {
  const { el, button } = ui;
  const en = ui.document.documentElement.lang === 'en';
  const path = mediaJobPath(job);
  const card = el('section', 'media-job');
  card.dataset.jobId = job.job_id;
  card.dataset.status = job.status;
  const title = el('div', 'media-heading');
  const status = el('span', 'media-state', mediaState(job,en));
  status.setAttribute('role','status');
  if (!actions.embedded) title.append(el('strong','',job.model.name));
  title.append(status);
  const details = [types[job.type][Number(en)], 'Seed ' + job.seed];
  if (job.model.procedural) details.unshift(en ? 'Procedural CPU tool' : 'Strumento procedurale CPU');
  const metrics = job.metrics;
  const count = (value: number | null | undefined, singular: string, plural: string) => {
    if (value != null) details.push(ui.formatNumber(value) + ' ' + (value === 1 ? singular : plural));
  };
  count(metrics?.triangles,en ? 'triangle' : 'triangolo',en ? 'triangles' : 'triangoli');
  count(metrics?.bones,en ? 'bone' : 'osso',en ? 'bones' : 'ossa');
  count(metrics?.frames,en ? 'frame' : 'fotogramma',en ? 'frames' : 'fotogrammi');
  if (metrics?.fps != null) details.push(ui.formatNumber(metrics.fps,1) + ' fps');
  if (metrics?.clip_duration_s != null) details.push((en ? 'Clip length ' : 'Durata video ') + ui.formatNumber(metrics.clip_duration_s,2) + ' s');
  if (metrics?.duration_s != null) details.push((en ? 'Processing time ' : 'Elaborazione ') + ui.formatNumber(metrics.duration_s,1) + ' s');
  if (metrics?.peak_vram_mb != null) details.push((en ? 'Peak VRAM ' : 'Picco VRAM ') + ui.formatNumber(metrics.peak_vram_mb) + ' MiB');
  if (!actions.embedded) card.append(title);
  const description = el('div','fine-print',details.join(' · '));
  if (actions.embedded && activeMedia(job)) {
    title.prepend(description);
    card.append(title);
  } else card.append(description);
  if (job.status === 'running' && job.progress != null) {
    const progress = el('progress');
    progress.max = 100;
    progress.value = job.progress;
    progress.setAttribute('aria-label',job.model.name);
    card.append(progress);
  }
  if (job.error) card.append(el('div','media-error',job.error));
  const controls = el('div','media-actions');
  if (activeMedia(job)) {
    controls.append(button(en ? 'Cancel generation' : 'Annulla generazione', async () => {
      if (!card.isConnected) return;
      await api.request('POST', path + '/cancel', {});
      if (card.isConnected) actions.refresh();
    }, {className:'button small subtle',icon:'stop'}));
  } else {
    const gallery = el('div','message-image-gallery');
    if (job.status === 'succeeded' && api.downloadFile) for (const file of job.outputs) {
      const filePath = path + '/files/' + file.name;
      if (!isMediaFile(filePath)) continue;
      const download = () => api.downloadFile!(filePath, file.name);
      const preview = path + '/preview/' + file.name;
      const available = file.bytes <= 8 * 1024 * 1024 && isMediaPreview(preview);
      if (!available && isMediaPreview(preview)) card.append(el('div','fine-print',
        en ? 'This file exceeds 8 MiB. Download it to view it.' : 'Il file supera 8 MiB. Scaricalo per visualizzarlo.'));
      const read = async () => {
        const result = await api.request<{base64:string;name:string;mime:string;bytes:number;sha256:string}>('GET',preview);
        if (result.name !== file.name || result.sha256 !== file.sha256 || result.bytes !== file.bytes || result.mime !== file.mime)
          throw new Error('Preview mismatch');
        return result.base64;
      };
      if (available && file.mime === 'image/png' && file.name.endsWith('.png')) {
        gallery.append(mediaThumbnail(file.name,file.bytes,read,download,ui));
      } else {
        if (available && file.mime === 'model/gltf-binary' && file.name.endsWith('.glb')) {
          card.append(meshThumbnail(file.name,file.bytes,read,ui,job.model.id));
        }
        if (available && file.mime === 'video/mp4' && file.name.endsWith('.mp4')) {
          const unavailable = en ? 'Preview unavailable. Download the MP4 to play it.' : 'Anteprima non disponibile. Scarica il file MP4 per riprodurlo.';
          const video = el('video');
          video.controls = video.playsInline = true;
          video.setAttribute('aria-label',file.name);
          const failed = () => { if (video.isConnected) video.replaceWith(el('div','media-error',unavailable)); };
          video.addEventListener('error',failed,{once:true});
          card.append(video);
          onPreviewVisible(video,async () => {
            try {
              const content = await read();
              if (!video.isConnected) return;
              if (file.bytes < 12 || canonicalBase64Bytes(content,8 * 1024 ** 2) !== file.bytes ||
                  atob(content.slice(0,16)).slice(4,8) !== 'ftyp') return failed();
              video.src = 'data:video/mp4;base64,' + content;
            } catch { failed(); }
          });
        }
        const size = file.bytes < 1024 ** 2 ? ui.formatNumber(file.bytes / 1024,1) + ' KiB' : ui.formatNumber(file.bytes / 1024 ** 2,1) + ' MiB';
        controls.append(button(file.name + ' · ' + size, download, {className:'button small',icon:'download'}));
      }
    }
    if (gallery.childElementCount) card.append(gallery);
    if (api.downloadFile) controls.append(button('Manifest JSON', () => api.downloadFile!(path,job.job_id + '.json'),
      {className:'button small subtle',icon:'download'}));
    if (job.status === 'succeeded' && actions.save)
      controls.append(button(en ? 'Save' : 'Salva', () => actions.save!(path), {className:'button small',icon:'folder'}));
    if (actions.reuse)
      controls.append(button(en ? 'Reuse seed' : 'Riusa seed', () => actions.reuse!(job), {className:'button small subtle',icon:'refresh'}));
  }
  card.append(controls);
  return card;
}

/** Poll only while a chat turn can start a job or a previous job is still active.
 * Changing the chat or owner invalidates in-flight replies, including a return to the same chat. */
export class MediaThread {
  private scope?: { id: string; history: number; revision: string; active: boolean; pending?: boolean; again?: boolean };
  private timer?: number;
  private readonly win: Window;
  private readonly api: ClientApi;
  private readonly changed: () => void;
  jobs: MediaJob[] = [];
  failed = false;

  constructor(win: Window, api: ClientApi, changed: () => void) {
    this.win = win;
    this.api = api;
    this.changed = changed;
    win.document.addEventListener('visibilitychange',this.visibility);
  }

  private visibility = () => {
    if (this.win.document.hidden) this.win.clearTimeout(this.timer);
    else this.refresh();
  };

  watch(id?: string, history = 0, revision = '', active = false) {
    if (this.scope?.id !== id || this.scope && this.scope.history !== history) {
      this.win.clearTimeout(this.timer);
      this.jobs = [];
      this.failed = false;
      this.scope = id ? {id,history,revision,active} : undefined;
      this.refresh();
    } else if (this.scope && (this.scope.revision !== revision || this.scope.active !== active)) {
      this.scope.revision = revision;
      this.scope.active = active;
      this.refresh();
    }
  }

  refresh() {
    const scope = this.scope;
    if (!scope || this.win.document.hidden) return;
    if (scope.pending) { scope.again = true; return; }
    this.win.clearTimeout(this.timer);
    scope.pending = true;
    const path = '/api/media?conversationId=' + encodeURIComponent(scope.id);
    void this.api.request<MediaSnapshot>('GET',path).then(value => {
      if (scope !== this.scope) return;
      if (!Array.isArray(value?.jobs)) {
        this.failed = true;
        this.changed();
        return;
      }
      const jobs = value.jobs.filter(job => job.conversationId === scope.id && isMediaManifest('/api/media/' + job.job_id));
      if (!this.failed && JSON.stringify(this.jobs) === JSON.stringify(jobs)) return;
      this.jobs = jobs;
      this.failed = false;
      this.changed();
    }, error => {
      if (scope !== this.scope) return;
      const denied = error instanceof ApiError && [401,403,404].includes(error.status);
      if (denied) this.jobs = [];
      this.failed = true;
      this.changed();
    }).finally(() => {
      scope.pending = false;
      if (scope !== this.scope || this.win.document.hidden) return;
      if (scope.again) { scope.again = false; this.refresh(); }
      else if (scope.active || this.jobs.some(activeMedia))
        this.timer = this.win.setTimeout(() => this.refresh(), this.failed ? 5000 : 2000);
    });
  }

  dispose() {
    this.watch();
    this.win.document.removeEventListener('visibilitychange',this.visibility);
  }
}
