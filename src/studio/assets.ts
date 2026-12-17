import type {ToolDefinition} from '../adapters/types.ts';
import type {MediaJob} from '../contracts.ts';
import {hash} from '../util.ts';

export const assetTool:ToolDefinition={
    name:'studio_assets',
    description:'Read the private asset registry of this conversation. The latest 200 jobs are considered. Get completed output checksums and dependency references, never prompt contents. Unknown rights require human review. Copy nextOffset to offset.',
    parameters:{type:'object',properties:{offset:{type:'integer',minimum:0,maximum:200}},required:[],additionalProperties:false}
};

// Derive the index from the canonical job records. Edits, deletions and
// membership changes cannot leave a second, stale copy of private assets.
export function assetIndex(jobs:readonly MediaJob[],offset=0){
    const assets=jobs.filter(j=>j.status==='succeeded' && j.outputs.length);
    const rows=assets.slice(offset,offset+3).map(j=>{
        const {prompt,...params}=j.params;
        const source={modelId:j.model.id,modelRevision:j.model.revision,workflow:j.model.code_commit,
            seed:j.seed,parameters:params,promptDigest:hash(prompt),license:j.model.license,
            inputDigests:j.inputs.map(f=>f.sha256)};
        const outputs=j.outputs.map(({sha256,bytes,mime,name})=>({sha256,bytes,mime,name}));
        return {jobId:j.job_id,revision:hash(JSON.stringify({source,outputs})),category:j.type,source,
            outputs,metrics:j.metrics,createdAt:j.created_at,rights:'review_required',release:'unapproved'};
    });
    const next=offset+rows.length;
    return {jobsInWindow:jobs.length,completed:assets.length,assets:rows,...(next<assets.length && {nextOffset:next})};
}
