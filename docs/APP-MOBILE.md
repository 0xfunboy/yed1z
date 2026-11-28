# Control Room mobile · proposta di prodotto

Dal telefono puoi già aprire [Server SSH](https://yed1z.ai/control#view=servers), controllare il runner e seguire le attività in [Agenti](https://yed1z.ai/control#view=agents). La prima versione mobile proposta parte da un compito preciso. Un operatore lontano dalla postazione deve poter identificare quale server richiede attenzione, capire quale progetto sta usando e decidere se intervenire.

## Tre schermate

| Schermata | Alla prima apertura | Azione dell’operatore |
|---|---|---|
| Server | Nome del nodo, ultima osservazione con data, raggiungibilità del runner SSH e risorse impegnate. Lo stato della GPU ha un indicatore distinto dal collegamento SSH. | Tocca il nodo. «Verifica SSH» richiede un campione al coordinator e ne mostra durata ed esito. |
| Attività | Progetto e missione sul nodo, agente impegnato, modello/account effettivi, ultima attività e data. | Apri il task, leggi gli eventi, pausa o invia un’istruzione nei casi già supportati dal coordinator. |
| Richieste | Richieste personali ancora aperte, azione da autorizzare, target, workspace e prove pertinenti. | Leggi l’operazione, verifica identità del progetto e stato corrente, poi scegli approvazione o rifiuto. Una richiesta già risolta da un collega si chiude mostrando l’esito aggiornato. |

```mermaid
flowchart LR
    Phone["Telefono · account personale"] -->|HTTPS| GW["Coordinator"]
    GW -->|SSH con host configurato| SR["Runner del target"]
    SR -->|Esito della verifica| GW
    GW -->|Eventi e stato osservato| Phone
    Phone -->|Apri il task| Project["Progetto · eventi · prove"]
```

## Prima verticale da collaudare

1. Aprire dal telefono un collegamento al progetto con una sessione scaduta. Dopo l’accesso, ritrovare lo stesso target.
2. Eseguire il controllo SSH su un nodo e aprire la missione di un altro nodo durante l’attesa. Associare ogni esito al target originario.
3. Simulare la caduta della rete dopo un’approvazione. Al ritorno della connessione, rileggere stato e ricevuta prima di riattivare i comandi. La UI mostra quando ha ricevuto l’ultimo evento.
4. Aprire la stessa missione dal telefono e da VS Code. Se l’operatore decide da una superficie, l’altra presenta il nuovo stato e conserva la propria navigazione.
5. Provare su un iPhone e un telefono Android reali, con lettore di schermo, tastiera virtuale aperta, ingrandimento, rotazione e connessione lenta. Misurare tempo per individuare il nodo e numero di passaggi per arrivare all’evidenza.

## Distribuzione e identità

La prima iterazione proposta usa la Web app responsive sul dominio del team. Un’installazione come PWA e notifiche opt-in per eventi che richiedono attenzione sono una seconda tappa. Nelle notifiche compare un riferimento all’attività; i dettagli si leggono dopo l’accesso. Host SSH, chiavi private e ricette restano sul coordinator. Quando il dispositivo è offline, le azioni operative tornano disponibili solo dopo il riallineamento con il server.

Questa è una proposta. Il rilascio attuale comprende il pannello responsive Web/VS Code e la verifica SSH su richiesta. Il collaudo touch su dispositivi fisici, le notifiche e una distribuzione tramite store hanno ancora bisogno di implementazione o prove proprie.
