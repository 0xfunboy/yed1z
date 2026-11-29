# Probe di audit RC5

Questi script riproducono limiti osservati nella RC5 su `main` a `2b05ccf478c0b15fa9053823c8ba3dc453ea93ca`. Un probe riuscito può confermare un difetto ancora aperto: non è un test che dichiara il requisito soddisfatto.

Eseguire dalla radice con Node 24.15 o successivo della serie 24:

```bash
node qa/audit-rc5/agent-limits.ts /tmp/agent-limits.json
node qa/audit-rc5/agent-dispatch.ts /tmp/agent-dispatch.json
node qa/audit-rc5/archive-limit.ts /tmp/archive-limit.json
node qa/audit-rc5/readiness-independence.ts /tmp/readiness-independence.json
```

- `agent-limits`: 21 casi su parser e HTTP reale locale, ruoli ammessi, 8/9/128 task, parallelismo e iterazioni 1–6.
- `agent-dispatch`: tre missioni sul coordinator reale, inferenza simulata, otto ricercatori con picco 3/6 e quattro coder con picco 1.
- `archive-limit`: 300 conversazioni sintetiche, metadati limitati a 250, incremento bloccato e recupero ancora possibile tramite ID.
- `readiness-independence`: una chat verificata perde la propria prova/capacità dopo un rifiuto HTTP 400 della richiesta separata con tool.

I listener, SQLite e workspace sono temporanei e rimossi a fine prova. Nessun account esterno, inferenza reale o SSH. I report della sessione sono in [release/evidence/rc5/live](../../release/evidence/rc5/live/); le analisi in [audit multiagente](../../docs/RC5-AUDIT-AGENTI.md) e [audit prodotto](../../docs/AUDIT-PRODOTTO-RC5-LIVE.md).
