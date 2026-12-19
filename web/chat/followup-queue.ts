import type { FollowupQueueView } from '../../src/contracts.ts';

interface Pending {
    id: string;
    fingerprint: string;
    afterRunId?: string;
}

// Keep the request ID across an uncertain delivery, including a webview reload.
// The session record contains no message, attachments, or account credentials.
export function followupRequest(win: Window, key: string, input: unknown, enqueue: boolean, afterRunId?: string) {
    const storageKey = 'yed1z.followup.' + key;
    const value = JSON.stringify(input);
    let digest = 2166136261;
    for (let i=0; i<value.length; i++) digest = Math.imul(digest ^ value.charCodeAt(i), 16777619);
    const fingerprint = value.length + '/' + (digest >>> 0);
    let pending: Pending | undefined;
    try { pending = JSON.parse(win.sessionStorage.getItem(storageKey) ?? 'null') ?? undefined; } catch { /* Storage is optional. */ }
    if (!pending || pending.fingerprint !== fingerprint) {
        if (!enqueue) return;
        const id = Array.from(win.crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2,'0')).join('');
        pending = {id, fingerprint, afterRunId};
        try { win.sessionStorage.setItem(storageKey, JSON.stringify(pending)); } catch { /* Request still has a unique ID. */ }
    }
    const {id} = pending;
    return {queue:{id, afterRunId:pending.afterRunId}, clear() {
        try {
            if (JSON.parse(win.sessionStorage.getItem(storageKey) ?? 'null')?.id === id) win.sessionStorage.removeItem(storageKey);
        } catch { /* Nothing persisted. */ }
    }};
}

export function renderFollowups(panel: HTMLElement, state: FollowupQueueView | undefined, waiting: boolean, english: boolean, thread: string, ui: {
    button: (label: string, action: () => Promise<void>) => HTMLButtonElement;
    guide?: (id:string,revision:number,undo:boolean)=>Promise<void>;
    edit: (id: string) => Promise<void>;
    remove: (id: string, revision: number) => Promise<void>;
    resume?: () => Promise<void>;
}): void {
    const items = state?.items ?? [];
    panel.hidden = !waiting && !items.length;
    const key = JSON.stringify([english, thread, state, waiting, !!ui.resume, !!ui.guide]);
    if (key === panel.dataset.render) return;
    panel.dataset.render = key;
    panel.replaceChildren();
    if (panel.hidden) return;
    const doc = panel.ownerDocument;
    const title = doc.createElement('span');
    title.textContent = items.length ? (english ? 'Queued messages' : 'Messaggi in coda') + ' · ' + items.length :
        english ? 'Your next message will be queued.' : 'Il prossimo messaggio verrà messo in coda.';
    panel.append(title);
    if (state?.paused) {
        const reason = doc.createElement('p');
        reason.textContent = (english ? 'Queue paused · ' : 'Coda in pausa · ') + state.paused;
        panel.append(reason);
        if (ui.resume) panel.append(ui.button(english ? 'Resume queue' : 'Riprendi coda', ui.resume));
    }
    if (!items.length) return;
    const list = doc.createElement('ol');
    for (const item of items) {
        const row = doc.createElement('li'), preview = doc.createElement('span');
        preview.textContent = item.text;
        row.append(preview, ui.button(english ? 'Edit' : 'Modifica', () => ui.edit(item.id)),
            ui.button(english ? 'Remove' : 'Rimuovi', () => ui.remove(item.id, item.revision)));
        if (item===items[0] && waiting && ui.guide && item.canGuide && !state?.paused) {
            const label=item.guideRun ? (english?'Send later':'Invia dopo') : (english?'Add to current work':'Aggiungi al lavoro');
            row.append(ui.button(label,()=>ui.guide!(item.id,item.revision,!!item.guideRun)));
            if (item.guideRun) {
                const status=doc.createElement('small');
                status.textContent=english?' At the next available step, otherwise sent afterwards.':' Al prossimo passaggio utile, altrimenti nel turno successivo.';
                row.append(status);
            }
        }
        list.append(row);
    }
    panel.append(list);
}
