import { CHAT_OUTPUT_LIMIT } from '../shared/context-budget.ts';

export const generationLimit = (reason?:string) =>
    !!reason && ['length','max_tokens','max_output_tokens','MAX_TOKENS'].includes(reason);

// This is an upper bound. Only use spare room after the mandatory sources,
// receipts, tools and images are packed. The run can reserve less than this.
export function toolResponseAllowance(base:number, window:number, configured:number|undefined,
    local:boolean, continuation:boolean, repairing:boolean) {
    const target = local ? (repairing ? 32_768 : continuation ? 16_384 : 8_192) : 16_384;
    const ceiling = configured ?? (local ? target : CHAT_OUTPUT_LIMIT);
    return Math.max(base, Math.min(ceiling, target, Math.floor(window / 3)));
}

export const smallerProposal =
    'The last generation reached its output limit. The entire proposal was discarded. No action from it was executed. '+
    'Continue from the verified receipts and do not replay completed work. Give only ONE small next action. '+
    'For code, implement a minimal working part first, then extend it in separate small edits, one file or patch per call. '+
    'Never bundle a project in a shell command. Keep the final answer concise and report any remaining work honestly.';
