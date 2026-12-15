# Esecutore multimediale su EVO02

Il gateway invoca `/home/funboy/yed1z-media/run` tramite un canale SSH senza terminale. Il comando esegue un job e termina. ComfyUI ascolta solo su una porta temporanea di `127.0.0.1`, con nodi personalizzati e servizi esterni disabilitati. Gli input, il database e gli output temporanei durano quanto il processo. La conservazione degli artefatti spetta al coordinatore.

Per la ricostruzione su CPU e i limiti dello scheletro verticale vedere [TripoSR](TRIPOSR.md). Il profilo `sprite-extrude` estrude direttamente una sagoma PNG trasparente. Questi percorsi usano lo stesso canale e lo stesso blocco locale delle immagini.

## Origine dei modelli

[ComfyUI v0.49.0](https://github.com/Comfy-Org/ComfyUI/tree/81ede5430d11d1b4020e8bf0d84fbf990896696e) usa GPL-3.0. I grafi TypeScript riprendono i workflow ufficiali per [Klein 4B distillato](https://github.com/Comfy-Org/workflow_templates/blob/23dd4fc5555b51eaf5adf73e70e5110b7d7dfa62/templates/image_flux2_klein_text_to_image.json) e [Qwen Edit 2511 senza LoRA](https://github.com/Comfy-Org/workflow_templates/blob/23dd4fc5555b51eaf5adf73e70e5110b7d7dfa62/templates/image_qwen_image_edit_2511.json). Per le texture il grafo attiva il wrapping su entrambi gli assi del modello e del VAE. Per le modifiche usa la risoluzione richiesta, con ritaglio centrale del primo riferimento se cambia il rapporto tra i lati.

Le schede di [Black Forest Labs](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B), [Qwen](https://huggingface.co/Qwen/Qwen-Image-Edit-2511) e [Wan](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B) indicano Apache-2.0. Le versioni compatibili con ComfyUI provengono dai repository ufficiali [Klein 4B](https://huggingface.co/Comfy-Org/Flux-2-Klein-4B), [Qwen Edit](https://huggingface.co/Comfy-Org/Qwen-Image-Edit), [Qwen Image](https://huggingface.co/Comfy-Org/Qwen-Image) e [Wan 2.2](https://huggingface.co/Comfy-Org/Wan-2.2). [weights.json](weights.json) contiene i nove percorsi, le revisioni e i digest SHA-256 attesi.

Il [workflow 5B ibrido](https://docs.comfy.org/tutorials/video/wan/wan2_2) usa un'immagine iniziale facoltativa. Il grafo salva i fotogrammi PNG originali nella directory del job. A GPU liberata, FFmpeg produce il video H.264 in MP4 e, su richiesta, il video Theora in OGV. Entrambi sono senza audio. L'esecutore verifica codec, dimensioni e durata con ffprobe e può anche archiviare i PNG con `zip`. Per contenere la dimensione degli allegati, l'esportazione ZIP richiede al massimo 16.900.000 pixel complessivi, calcolati moltiplicando larghezza, altezza e numero di fotogrammi.

## Installazione sull'host

La directory privata su EVO02 contiene il clone `ComfyUI`, `venv` con Python 3.14 e PyTorch per ROCm 10 gfx1151, `models` e la dipendenza Node `sharp`. Per isolare PyTorch è stata copiata la directory dei pacchetti dell'ambiente ROCm già presente dentro un nuovo virtualenv, prima dell'installazione di `ComfyUI/requirements.txt`. La copia esclude vLLM, estraneo a ComfyUI. Il file locale `packages.txt` identifica le versioni Python. Il runtime Node usa `npm ci --ignore-scripts` nella directory privata con i due file `package*.json` di questa cartella.

L'esecutore imposta `ROCM_PATH` sull'SDK privato per rendere disponibile `libamd_smi.so`. Per compilare il supporto HIP di Triton servono GCC e gli header del Python in uso. Su EVO02 il pacchetto ufficiale Ubuntu `libpython3.14-dev=3.14.4-1ubuntu0.2` ha SHA-256 `6f2e99c80311934d0a031bb12fe2faca684b05e5b6bb225fe9a07a5c05fdb3da`. È stato scaricato tramite `apt-get download` ed estratto con `dpkg-deb -x` sotto `support/`. Solo il processo ComfyUI riceve il relativo `CPATH`.

Anche i pacchetti Ubuntu di FFmpeg 8.0.1-3ubuntu2 e delle sue dipendenze mancanti sono stati estratti localmente. La directory `ffmpeg/debs/` conserva l'elenco e il file `SHA256SUMS`. Gli strumenti si trovano sotto `ffmpeg/usr/bin` e utilizzano le librerie in `ffmpeg/usr/lib/x86_64-linux-gnu`. La build include libx264, libtheora e libvorbis. Per lo ZIP si usa Info-ZIP 3.0 già disponibile su EVO02.

Per ripristinare un peso, scaricare su EVO02 l'URL composto da `source/resolve/revision/file` con i valori del registro. Verificare dimensione e SHA-256 prima di rinominare il file parziale. Il percorso finale sotto `models/` mantiene la struttura interna di `split_files/`. Prima dell'inferenza l'esecutore verifica il commit e lo stato del checkout ComfyUI. Ricalcola il digest dei pesi nuovi o modificati, tenendo traccia di dispositivo, inode, dimensione e orari di modifica e cambio di stato.

Il controllo dei tipi dell'esecutore richiede anche le dichiarazioni TypeScript di `sharp` in `ops/media/node_modules`. Dal checkout Gateway i comandi seguenti controllano il codice e creano il bundle. Su EVO02 va collocato come `run.mjs`, eseguibile solo dal proprietario, con un collegamento `run` a quel file. L'interprete è il Node 22 di Ubuntu.

```bash
node_modules/.bin/tsc --project ops/media/tsconfig.json
node --test ops/media/*.test.ts
node_modules/.bin/esbuild ops/media/run.ts --bundle --platform=node --format=esm --target=node22 --external:sharp --outfile=run.mjs
```

## Protocollo e risorse

Il [client SSH](../../src/media/worker.ts) invia una riga JSON `WorkerPayload` e lascia aperto lo stream. EOF annulla il job. L'esecutore emette righe JSON con `progress`, poi un risultato con `outputs`, `metrics` e `host`. I nomi e i dati in base64 sono separati. Un errore o un annullamento produce un codice di uscita diverso da zero.

Il limite assoluto è di 12 ore per job. L'esecutore interrompe anche i lavori fermi da un'ora. Ogni avanzamento di fase o del campionamento di ComfyUI riavvia il conteggio dell'inattività, anche quando la percentuale visualizzata resta uguale dopo l'arrotondamento. Le letture periodiche dello stato e gli eventi duplicati non prolungano il tempo disponibile. Per i profili CPU, privi di campionamento, rimane il limite di un'ora. L'avvio di ComfyUI ha una scadenza separata di due minuti.

Per i test usare l'ammissione del gateway. Il blocco condiviso sul coordinatore protegge la transizione tra Qwen e DeepSeek. Il processo sul nodo detiene anche `runtime.lock` fino all'uscita di ComfyUI e verifica che DeepSeek e il dispositivo di calcolo siano inattivi prima di avviare l'inferenza. Avviare il bundle mediante `run` conserva il blocco definito nella prima riga del programma.

Su questa GPU integrata il picco in MiB misura ogni 200 ms l'aumento della somma di `mem_info_vram_used` e `mem_info_gtt_used` rispetto al valore prima dell'avvio. È una misura campionata del nodo e può perdere picchi più brevi. Il campo CUDA rimane nullo su ROCm.
