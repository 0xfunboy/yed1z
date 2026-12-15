# Ricostruzione di oggetti con TripoSR

L'esecutore di EVO02 usa la [CLI ufficiale](https://github.com/VAST-AI-Research/TripoSR/blob/107cefdc244c39106fa830359024f6a2f1c78871/run.py) di [TripoSR](https://huggingface.co/stabilityai/TripoSR/tree/5b521936b01fbe1890f6f9baed0254ab6351c04a) su CPU. La [licenza MIT](https://github.com/VAST-AI-Research/TripoSR/blob/107cefdc244c39106fa830359024f6a2f1c78871/LICENSE) comprende codice e pesi. Conservare il testo della licenza con il software. Il modulo di visione legge anche il [file di configurazione DINO](https://huggingface.co/facebook/dino-vitb16/blob/f205d5d8e640a89a2b8ef0369670dfc37cc07fc2/config.json) con [licenza Apache-2.0](https://github.com/facebookresearch/dino/blob/main/LICENSE). I pesi di visione sono già nel checkpoint di TripoSR.

## Utilizzo

Il generatore **triposr** supporta **mesh.from_image** da una singola immagine PNG, JPEG o WebP. Inquadrare al centro un oggetto intero su sfondo grigio neutro oppure trasparente. Una sola vista non determina in modo univoco la geometria nascosta.

Il programma conserva il canale alfa esistente. Per un'immagine opaca con un unico soggetto ben distinto e bordi di colore quasi uniforme, uniforma al grigio soltanto lo sfondo raggiungibile dai bordi. Le zone chiare racchiuse nella sagoma restano intatte. Su fondi chiari può escludere anche una piccola ombra laterale a contatto con lo sfondo sotto un oggetto colorato. Questa stima può confondere un dettaglio poco saturo con un'ombra. Usare un PNG trasparente per controllare il contorno con precisione.

Il ritaglio conserva le proporzioni e occupa l'85% del lato maggiore su una tela grigia di 512 × 512 pixel, come previsto dall'[inquadratura ufficiale](https://github.com/VAST-AI-Research/TripoSR/blob/107cefdc244c39106fa830359024f6a2f1c78871/tsr/utils.py). Se la scena è complessa, il contrasto è debole o l'immagine è già su grigio neutro, il programma mantiene l'inquadratura originale. La preparazione è deterministica e non usa pesi aggiuntivi.

Il modello usa l'immagine. Prompt e seed restano nel manifest per tracciare il lavoro. Il parametro **target_polygons** orienta la risoluzione di marching cubes da 32 a 192 celle per lato. Il numero effettivo di triangoli dipende dalla superficie ricostruita. Il GLB incorporato nella risposta usa l'asse Y verticale, normali smussate e una texture PNG che interpola i colori previsti ai vertici. Le isole UV sono separate per triangolo. Il campionamento lineare senza mipmap evita di mescolare isole diverse.

Per animare un oggetto flessibile, **sprite-rig** accetta l'identificativo del job della stessa conversazione e aggiunge quattro ossa lungo l'asse Y. I pesi di ciascun vertice interpolano le due ossa adiacenti in base all'altezza. La catena consente flessioni semplici. Non identifica arti o articolazioni anatomiche.

## Installazione isolata

La directory privata **tripo/** è accanto al bundle Node. La struttura di ripristino è la seguente.

- **source/** contiene il checkout pulito di VAST-AI-Research/TripoSR al commit **107cefdc244c39106fa830359024f6a2f1c78871**.
- **venv/** contiene CPython 3.11.18 gestito da uv 0.13.15 e [PyTorch 2.8.0+cpu per Linux x86_64](https://download-r2.pytorch.org/whl/cpu/torch-2.8.0%2Bcpu-cp311-cp311-manylinux_2_28_x86_64.whl#sha256=cb06175284673a581dd91fb1965662ae4ecaba6e5c357aa0ea7bb8b84b6b7eeb). Le dipendenze della CLI seguono [requirements.txt](https://github.com/VAST-AI-Research/TripoSR/blob/107cefdc244c39106fa830359024f6a2f1c78871/requirements.txt). Gradio serve solo alla demo. Il file locale **cli-requirements.txt** fissa anche NumPy 1.26.4, OpenCV headless 4.11.0.86, scikit-image 0.24.0, huggingface-hub 0.17.3 e rembg 2.0.61 con runtime CPU. La CLI importa rembg anche quando la rimozione dello sfondo è disattivata.
- **torchmcubes/** contiene il [sorgente MPL-2.0](https://github.com/tatsy/torchmcubes/tree/a9ac95aa329957ba646e7bb057f825f5dfa77f38). Compilarlo seguendo le istruzioni del progetto dopo PyTorch, scikit-build-core e pybind11. Il comando **uv pip install --python venv/bin/python --no-build-isolation ./torchmcubes** usa la stessa ABI di PyTorch. Conservare **packages.txt** generato da uv pip freeze.
- **weights/** contiene model.ckpt e config.yaml. Scaricare ogni file da **source/resolve/revision/file** usando i campi di [tripo-weights.json](tripo-weights.json) e confrontare dimensioni e SHA-256 prima di attivarlo.
- **hf/hub/models--facebook--dino-vitb16/snapshots/REVISION/config.json** contiene esclusivamente la configurazione ufficiale DINO. Il file **hf/hub/models--facebook--dino-vitb16/refs/main** contiene la stessa revisione completa senza terminatore di riga.

Il processo invoca run.py con modello locale, dispositivo CPU, rimozione dello sfondo disattivata e cache Hugging Face offline. I dispositivi CUDA, HIP e ROCr rimangono esclusi. Le directory di lavoro e i file temporanei appartengono al singolo job. L'annullamento termina il processo figlio prima della rimozione della directory. Il campo **peak_vram_mb** rimane nullo per i lavori CPU.
