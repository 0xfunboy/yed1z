# Usare i generatori locali in YED1Z

## Dalla chat al progetto

Apri una conversazione e chiedi «Quali modelli ho a disposizione?». Il coordinatore risponde usando l’inventario autorizzato per il tuo profilo. All’inizio di ogni turno fornisce al modello nome, origine e capacità disponibili. Per cataloghi estesi raggruppa i nomi per capacità e offre le schede successive con `list_models`. Le schede non contengono nomi personali degli account, chiavi o indirizzi degli esecutori. Una nuova registrazione valida compare al turno seguente.

Scegli un modello testuale, poi chiedi per esempio «Genera un’icona originale di un cristallo azzurro su fondo uniforme con seed 42». Per scegliere esplicitamente il motore apri **Seleziona modello → Multimediali locali**. La scelta vale per un messaggio. Nella stessa chat puoi chiedere un’altra vista, modificare uno dei risultati, scrivere uno script o proseguire il lavoro sul progetto.

Segui la generazione nel messaggio o con `/status`. Apri il passaggio per vedere direttamente le anteprime disponibili di immagini, video e modelli 3D. Il coordinatore verifica l’accesso anche al momento della lettura. Per i file oltre 8 MiB usa il download. In VS Code locale **Salva** apre la scelta del nome e della posizione per un file, oppure della cartella per più file. I file esistenti restano invariati. Il manifest si scarica separatamente. Sul web puoi scaricare i risultati. Durante lo sviluppo il modello può anche [salvare direttamente nel progetto](TOOL-CALLING.md#portare-un-asset-nel-gioco) con i permessi della chat.

## Nodi e organizzazione

| Nodo | Sistema e hardware osservati | Ruolo |
|---|---|---|
| EVO01 | Ubuntu 26.04.1 LTS, Linux 7.0.0-48, Ryzen AI Max+ 395 e Radeon 8060S, circa 122 GiB di RAM visibile e 951 GiB liberi prima delle prove | Coordinatore YED1Z, ammissione Dual Strix, motore Gufo e parte del motore distribuito |
| EVO02 | Ubuntu 26.04.1 LTS, Linux 7.0.0-38, Ryzen AI Max+ 395 e Radeon 8060S, circa 122 GiB di RAM visibile e 1,3 TiB liberi prima delle prove | Secondo nodo di DeepSeek oppure esecutore privato degli asset |

Ogni macchina dispone di 128 GB nominali di memoria unificata. Il limite GTT è circa 120 GiB per nodo. La GPU condivide la RAM con il sistema e il totale dei due nodi non è allocabile da un singolo processo. I due host usano amdgpu. NVIDIA e CUDA non si applicano. La prova di ComfyUI su EVO02 ha rilevato gfx1151, HIP 7.15 e PyTorch 2.13.0+ROCm 10.0.0. Il nome interno del dispositivo PyTorch può iniziare con `cuda` anche in questa configurazione. Il manifest riporta `cuda: null`.

Il gateway e il ponte di ammissione di Dual Strix continuano a gestire i motori di testo. Gufo residente usa il primo nodo. DeepSeek V4.1 Flash usa entrambi con il suo motore distribuito. Il coordinatore estende il medesimo scheduler con una risorsa esclusiva per EVO02. Quando Gufo è pronto, testo su EVO01 e generazione su EVO02 possono sovrapporsi. Un cambio distribuito attende invece la liberazione del secondo nodo. A freddo il coordinatore acquisisce entrambi i nodi insieme e verifica l’attivazione prima dell’avvio GPU. I lavori CPU passano dalla stessa coda senza richiedere l’attivazione di Gufo. **Server-Prod-GPU resta estraneo a questa pipeline.**

La priorità delle chat e la rotazione fra utenti e progetti restano quelle del coordinatore. Dopo tre sorpassi lo scheduler protegge il lavoro in attesa. Il tempo di generazione condivisa viene escluso dal conto alla rovescia di attesa predefinito per il modello locale. Una scadenza esplicita, l’annullamento e il budget complessivo del turno rimangono efficaci.

Il processo su EVO02 parte solo per il singolo lavoro. Il coordinatore usa SSH verso l’host configurato, il blocco di commutazione esistente e un blocco sul secondo nodo. Il processo di ComfyUI, in un ambiente separato, ascolta su loopback per la durata del lavoro. Alla fine viene terminato per liberare i pesi. In caso di perdita del collegamento il coordinatore attende conferma indipendente della liberazione del blocco. Al riavvio riprende le richieste API ancora in attesa, annulla le proposte dei turni interrotti rimaste in coda e tratta le esecuzioni interrotte come fallite senza ripeterle.

## API del coordinatore

La base HTTPS è `https://yed1z.ai/api/media`. Usa le normali credenziali personali del coordinatore. L’utente deve avere accesso ai generatori e possedere la conversazione indicata. Non occorre esporre ComfyUI o il servizio SSH al client.

| Metodo e percorso relativo alla base | Risultato |
|---|---|
| GET sulla base | Catalogo attuale e ultimi lavori personali. Il filtro `?conversationId=…` seleziona la chat. |
| POST sulla base | JSON con `conversationId` e la richiesta. Restituisce HTTP 202 e il manifest iniziale con `job_id`. |
| GET /{job_id} | Manifest JSON, stato, posizione, avanzamento, file, hash, versioni, seed e misure |
| GET /{job_id}/files/{nome} | Download binario con verifica SHA-256 |
| GET /{job_id}/preview/{nome} | Anteprima PNG, GLB o MP4 in Base64, fino a 8 MiB |
| POST /{job_id}/cancel | Annullamento, con attesa della fine del processo |
| DELETE /{job_id} | Rimuove un lavoro terminato e i relativi file |

Gli stati sono `queued`, `running`, `succeeded`, `failed` e `cancelled`. La coda accetta fino a 16 richieste in corso per utente. Il manifest registra sempre il seed, anche quando il metodo è deterministico. I file vengono mantenuti per otto giorni dopo il completamento, salvo eliminazione esplicita o rimozione della chat. Modificare la cronologia della conversazione invalida l’accesso alle versioni precedenti. Scarica gli asset destinati al progetto.

### Esempi di richieste

Ogni riga è un corpo JSON indipendente. Sostituisci gli identificativi di esempio con quelli della stessa conversazione. Le richieste funzionano per i tipi pubblicati da GET. Con `inputJobId` si può usare `inputIndex` a partire da zero per scegliere una vista specifica. In alternativa usa `attachmentId` per un’immagine allegata a un messaggio, oppure `inputs` per caricare direttamente fino a tre file. Il corpo HTTP deve rientrare in 7 MiB compresa la codifica Base64.

```jsonl
{"conversationId":"CHAT","type":"image.generate","prompt":"Cristallo azzurro su fondo uniforme","seed":42,"width":512,"height":512}
{"conversationId":"CHAT","type":"image.edit","prompt":"Colora di rosso il cristallo","inputJobId":"IMMAGINE","params":{"views":2}}
{"conversationId":"CHAT","type":"image.texture","prompt":"Pavimento di pietre e muschio","width":1024,"height":1024}
{"conversationId":"CHAT","type":"mesh.from_image","modelId":"triposr","prompt":"Ricostruisci l’oggetto","inputJobId":"IMMAGINE","params":{"target_polygons":20000}}
{"conversationId":"CHAT","type":"mesh.from_image","modelId":"sprite-extrude","prompt":"Estrudi la sagoma","inputs":[{"name":"sprite.png","base64":"PNG_CON_TRASPARENZA"}]}
{"conversationId":"CHAT","type":"rig.auto","modelId":"sprite-rig","prompt":"Aggiungi quattro ossa","inputJobId":"ESTRUSIONE"}
{"conversationId":"CHAT","type":"video.generate","prompt":"Cristallo fluttuante e polvere luminosa","width":512,"height":320,"params":{"frames":49,"export":["ogv","zip"]}}
```

Per le immagini sono ammessi lati fra 256 e 2048 a passi di 16, per le texture potenze di due con lati uguali. Le viste sono generate separatamente e non garantiscono coerenza geometrica fra gli angoli. Per il video usa multipli di 32, al massimo 921.600 pixel per fotogramma, e da 49 a 117 fotogrammi a passi di quattro. Per lo ZIP il prodotto larghezza × altezza × fotogrammi è limitato a 16.900.000. I file di un singolo lavoro devono rientrare in 64 MiB totali.

## Registro operativo e ripristino

[Configurazione dell’esecutore](../ops/media/README.md) · [Revisioni e SHA-256 dei pesi](../ops/media/weights.json) · [Configurazioni e pesi TripoSR](../ops/media/tripo-weights.json)

Il coordinatore legge il file indicato da `YED1Z_MEDIA_REGISTRY`, di proprietà dell’utente del servizio e senza scrittura per gruppo o altri. Dopo il collaudo, l’operatore genera il JSON con `node ops/media/inventory.ts REVISIONE_SORGENTE --verified ID1 ID2`, lo verifica e lo sostituisce atomicamente con permessi 0600. Il catalogo si aggiorna a caldo. Un record non valido disattiva le nuove generazioni, lasciando disponibile la chat. Per aggiungere una capacità serve un esecutore compatibile collaudato. La registrazione di un modello testuale segue invece il catalogo esistente.

Per sospendere le nuove richieste si può pubblicare un registro con `{"models":[]}`. Prima di cambiare l’esecutore attendere il rilascio del blocco del nodo. Conservare il registro, il bundle dell’esecutore e il runtime del coordinatore precedenti per il ripristino. Le conversazioni e i lavori registrati restano nel coordinatore.

## Scelte di compatibilità

Per i modelli di immagine e video ho verificato le schede e i grafi elencati nella [configurazione di ComfyUI](../ops/media/README.md). Per le clip brevi il [catalogo ufficiale Wan](https://huggingface.co/Wan-AI) offre [Wan 2.2 TI2V 5B](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B) con la stessa rete per testo e immagine. Non ho trovato una versione successiva equivalente con pesi pubblici e licenza Apache 2.0. Ho evitato ulteriori varianti da 14B per contenere il tempo di occupazione del nodo condiviso e il consumo di memoria. LTX-Video è opzionale e rimane escluso in assenza di una verifica specifica della licenza della variante.

Per il 3D ho scelto [TripoSR](https://huggingface.co/stabilityai/TripoSR) in un ambiente CPU isolato. La [scheda dell’esecutore 3D](../ops/media/TRIPOSR.md) dettaglia dipendenze, licenza MIT e limiti. Una vista singola richiede di stimare le superfici nascoste. Verifica il risultato da tutti i lati, soprattutto prima di usarlo in un gioco. Il numero di triangoli richiesto è indicativo. Le mesh hanno una texture di colore incorporata. Le mappe PBR aggiuntive e le animazioni non vengono generate. Sprite 3D estrude una sagoma trasparente. Il rig procedurale richiede il GLB di TripoSR o Sprite 3D generato in questa conversazione e applica quattro ossa lungo l’asse verticale. Non riconosce le articolazioni di un personaggio.

- [TRELLIS.2](https://github.com/microsoft/TRELLIS.2) richiede NVIDIA con CUDA. La [pipeline di riferimento](https://huggingface.co/microsoft/TRELLIS.2-4B/blob/main/pipeline.json) include [RMBG-2.0](https://huggingface.co/briaai/RMBG-2.0), che richiede condizioni specifiche per l’uso commerciale.
- [UniRig](https://github.com/VAST-AI-Research/UniRig) e [Pixal3D](https://github.com/TencentARC/Pixal3D) includono dipendenze CUDA nei percorsi di installazione pubblicati. Non sono stati distribuiti sui nodi AMD.
- Hunyuan, AniGen, FLUX.2 9B e Dev sono stati esclusi come richiesto. Non sono stati installati pesi provenienti da repository non ufficiali.

## Collaudo su EVO02

Ho usato un coordinatore isolato, HTTP autenticato, credenziali di prova e l’esecutore reale. In un test aggiuntivo a tre turni una chat con risposte testuali programmate ha chiesto l'icona, la ricostruzione e il rig. Il modello di conversazione è rimasto selezionato. L’hash del file di ingresso di ciascun passaggio successivo coincide con quello del risultato precedente. Le prove del catalogo, delle code e dei protocolli dei modelli testuali usano anche simulatori per riprodurre le condizioni di occupazione, commutazione e revoca.

1. Ho interrogato il catalogo dall’API prima di ogni prova. I sei tipi di lavoro sono rappresentati nel registro finale.
2. FLUX.2 klein 4B ha generato due PNG identici da 512 × 512 con seed 42 e quattro passi. Il SHA-256 è `ebf6e0e30ccbc72a3085b2b0463649da3413ede8602a5056091bc86162e3a581`. Il percorso via chat ha riprodotto lo stesso hash.
3. TripoSR ha ricostruito il cristallo in un GLB da 14.496 triangoli con texture incorporata a fronte di un obiettivo di 20.000. La prima prova includeva una porzione dello sfondo beige. Dopo la correzione della maschera ho controllato il risultato da tre angoli. Il retro stimato è più scuro del fronte. Blender 5.0.1 ha importato geometria, UV e texture.
4. Blender ha importato la versione con quattro ossa e verificato la presenza di pesi su tutti i vertici. Ha importato anche l’estrusione di una sagoma trasparente da 8.468 triangoli, con e senza scheletro.
5. L’annullamento durante il campionamento di FLUX ha portato il lavoro allo stato `cancelled` dopo 10,19 secondi dall’avvio. Il dispositivo è tornato libero. La somma VRAM e GTT è passata da 173.600.768 byte a 16.647.143.424 durante la prova, poi di nuovo a 173.600.768.
6. Ho affiancato la texture da 512 × 512 in una griglia 2 × 2. Nessuna giuntura evidente sul campione. Il salto medio ai bordi è risultato 0,79 volte quello interno sull’asse orizzontale e 0,90 su quello verticale.
7. La prova da testo con Wan a 512 × 320 ha prodotto 49 fotogrammi a 24 fps, per 2,042 secondi. FFmpeg 8.0.1 su EVO02 include gli encoder libx264, libtheora e libvorbis. Ho decodificato per intero sia MP4 H.264 sia OGV Theora e verificato i 49 PNG distinti per nome e il CRC dello ZIP. Le clip sono mute.
8. Le durate sotto comprendono le operazioni dell’esecutore dal rilascio della coda alla consegna del risultato al coordinatore. Il picco GPU è la differenza campionata in MiB di VRAM e GTT sul nodo AMD, con passo di 200 ms. I lavori CPU riportano il campo GPU nullo.

| Lavoro | Configurazione della prova | Durata in secondi | Picco MiB |
|---|---|---:|---:|
| FLUX.2 klein 4B | Icona 512 × 512, due esecuzioni | 12,61 e 12,22 | 16.299 |
| FLUX.2 klein 4B | Texture 512 × 512 | 13,45 | 17.144 |
| Qwen Image Edit 2511 | 512 × 512, 14 passi | 151,05 | 30.788 |
| Qwen Image Edit 2511 | 1024 × 1024, 16 passi | 266,28 | 35.984 |
| TripoSR | Cristallo | 12,63 | CPU |
| Rig del cristallo | Quattro ossa | 0,37 | CPU |
| Sprite 3D | PNG trasparente | 0,31 | CPU |
| Rig della sagoma | Quattro ossa | 0,32 | CPU |
| Wan 2.2 TI2V 5B | Testo, 20 passi, tre esportazioni | 63,13 | 25.342 |
| Wan 2.2 TI2V 5B | Immagine 512 × 512, 20 passi, MP4 | 96,34 | 30.266 |

Il primo tentativo di FLUX si è fermato perché mancavano gli header Python per Triton. Ho aggiunto gli header nell’ambiente privato su EVO02 e ripetuto i test. Nella modifica a 512 px Qwen ha cambiato l’azzurro in rosso ma ha ritagliato il soggetto. La seconda prova a 1024 px con indicazioni sui margini ha mantenuto l’inquadratura. Confronta sempre l’anteprima con il riferimento. Il campione video da testo ha un movimento limitato. Quando è importante mantenere il disegno di partenza, conviene fornire un’immagine.

Queste sono misure di singole richieste di prova con seed 42. Aumentare passi, viste, risoluzione e durata può cambiare molto tempi e memoria. Il limite operativo del processo è 12 ore. Dopo un’ora senza avanzamento reale l’esecutore chiude il lavoro e libera le risorse. Le letture periodiche dello stato non azzerano il timer.
