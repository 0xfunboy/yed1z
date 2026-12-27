import type { droppedFiles, hasDraggedFiles } from '../../web/workbench/file-drop.ts';

type UploadReply = {id: number; ok: boolean; bytes?: number; error?: string; conflict?: boolean};

// Serialized into the isolated upload webview. Pass every dependency explicitly.
export function uploadPicker(bridge: {postMessage(message: unknown): void}, en: boolean, limit: number,
    hasFiles: typeof hasDraggedFiles, extract: typeof droppedFiles) {
    const input = document.querySelector('input')!;
    const zone = document.querySelector('main')!;
    const button = document.querySelector('button')!;
    const list = document.querySelector('ul')!;
    const status = document.getElementById('upload-status')!;
    const progress = document.querySelector('progress')!;
    const text = (it: string, english: string) => en ? english : it;
    const uncertain = text('Caricamento non confermato. Controlla la cartella.', 'Upload not confirmed. Check the folder.');
    let sequence = 0;
    let waiting: ((value: UploadReply) => void) | undefined;
    window.addEventListener('message', event => {
        if (event.data?.id === sequence && typeof event.data?.ok === 'boolean') waiting?.(event.data);
    });
    function write(file: File, content: string) {
        const id = ++sequence;
        return new Promise<UploadReply>((resolve, reject) => {
            const timer = window.setTimeout(() => resolve({id, ok:false, error:uncertain}), 120_000);
            waiting = reply => { window.clearTimeout(timer); resolve(reply); };
            try { bridge.postMessage({id, name:file.name, content}); }
            catch (error) { window.clearTimeout(timer); reject(error); }
        });
    }
    function read(file: File) {
        return new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onprogress = event => {
                if (event.lengthComputable && event.total > 0) progress.value = event.loaded / event.total;
            };
            reader.onerror = reader.onabort = () => reject(Error(text('Lettura non riuscita', 'Read failed')));
            reader.onload = () => {
                const content = String(reader.result).split(',')[1];
                if (content?.length !== 4 * Math.ceil(file.size / 3)) reject(Error(text('Lettura non riuscita', 'Read failed')));
                else resolve(content);
            };
            reader.readAsDataURL(file.slice());
        });
    }
    async function send(files: File[] | undefined) {
        if (button.disabled) return;
        progress.hidden = true;
        list.replaceChildren();
        status.classList.remove('error');
        if (!files?.length) {
            status.classList.add('error');
            status.textContent = text('Trascina solo file leggibili, senza cartelle.', 'Drop readable files only, without folders.');
            return;
        }
        button.disabled = true;
        let confirmed = 0;
        let unconfirmed = false;
        for (const [index,file] of files.entries()) {
            const row = list.appendChild(document.createElement('li'));
            const label = (index+1) + '/' + files.length + ' · ' + file.name;
            row.textContent = file.name + ' …';
            progress.hidden = false;
            progress.max = 1;
            progress.value = 0;
            status.textContent = text('Lettura', 'Reading') + ' ' + label;
            try {
                if (file.size > limit) throw Error(text('Supera 5 MiB', 'Over 5 MiB'));
                const content = await read(file);
                // The editor bridge reports completion, not network byte counts.
                progress.removeAttribute('value');
                status.textContent = text('Caricamento', 'Uploading') + ' ' + label + ' · ' +
                    text('Attendo conferma', 'Awaiting confirmation');
                unconfirmed = true;
                const reply = await write(file, content);
                if (reply.conflict) unconfirmed = false;
                if (!reply.ok || reply.bytes !== file.size) throw Error(reply.error || uncertain);
                unconfirmed = false;
                confirmed++;
                row.textContent = file.name + ' · ' + text('Caricato', 'Uploaded') + ' · ' + reply.bytes + ' B';
            } catch (e) {
                row.className = 'error';
                row.textContent = file.name + ' · ' + (e instanceof Error ? e.message : text('Errore', 'Failed'));
                if (unconfirmed) break;
            } finally { waiting = undefined; }
        }
        progress.max = files.length;
        progress.value = confirmed;
        status.classList.toggle('error', confirmed < files.length);
        status.textContent = text('File caricati ', 'Files uploaded ') + confirmed + '/' + files.length +
            (unconfirmed ? ' · ' + uncertain : '');
        button.disabled = false;
    }
    button.onclick = () => input.click();
    input.onchange = () => {
        const files = Array.from(input.files || []);
        input.value = '';
        if (files.length) void send(files);
    };
    function over(event: DragEvent) {
        if (!hasFiles(event.dataTransfer)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) event.dataTransfer.dropEffect = button.disabled ? 'none' : 'copy';
        zone.classList.toggle('over', !button.disabled);
    }
    window.addEventListener('dragenter', over, true);
    window.addEventListener('dragover', over, true);
    window.addEventListener('dragleave', event => {
        if (!event.relatedTarget) zone.classList.remove('over');
    }, true);
    window.addEventListener('drop', event => {
        zone.classList.remove('over');
        if (!event.dataTransfer || !hasFiles(event.dataTransfer)) return;
        event.preventDefault();
        event.stopPropagation();
        void send(extract(event.dataTransfer));
    }, true);
}
