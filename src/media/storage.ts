import type {Store} from '../store.ts';
import {assert} from '../util.ts';
import {existsSync,statfsSync} from 'node:fs';
import {join} from 'node:path';

const MiB=2**20;
export function reserveMedia(store:Store,owner:string,inputs:number,unpin=false){
    // SQLite admission and insertion execute synchronously on the sole writer.
    // Count pending inputs and reserve the maximum complete receipt per job.
    const usage=store.db.prepare(`WITH jobs AS (
        SELECT owner,CASE WHEN json_extract(data,'$.job.status') IN ('queued','running') THEN 67108864 ELSE 0 END AS pending,
        coalesce(json_extract(data,'$.job.retained'),0) AS kept,
        CASE WHEN json_extract(data,'$.job.status') IN ('queued','running')
        THEN 67108864 + coalesce((SELECT sum(json_extract(i.value,'$.bytes')) FROM json_each(data,'$.job.inputs') i),0)
        ELSE coalesce((SELECT sum(json_extract(o.value,'$.bytes')) FROM json_each(data,'$.job.outputs') o),0) END AS bytes
        FROM entities WHERE kind='media-job')
        SELECT sum(bytes) AS total,sum(pending) AS pending,sum(CASE WHEN owner=? AND kept=0 THEN bytes ELSE 0 END) AS personal FROM jobs`).get(owner)!;
    const reserve=inputs+(unpin?0:64*MiB);
    assert(inputs<=64*MiB || unpin,413,'MEDIA_INPUT','Ingressi superiori a 64 MiB.');
    assert(Number(usage.personal)+reserve<=1024*MiB && (unpin || Number(usage.total)+reserve<=4608*MiB),
        409,'MEDIA_STORAGE','Spazio temporaneo esaurito. Scarica e rimuovi i lavori che non servono.');
    if(unpin)return;
    const dir=join(store.directory,'media');
    const disk=statfsSync(existsSync(dir)?dir:store.directory);
    assert(disk.bavail*disk.bsize>2**30+reserve+Number(usage.pending),503,'MEDIA_DISK','Spazio locale insufficiente.');
}
