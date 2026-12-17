import type { ChatMessage } from '../contracts.ts';
import { gameIntent, manifestTool } from './gateway.ts';
import { recipes } from './recipes.ts';

const requestsStudio = (text:string) => gameIntent(text) ||
    recipes.some(recipe=>text.toLowerCase().includes(recipe.title.toLowerCase()));

// Carry the topic across short follow-ups in this conversation. The history
// only selects a tool family, it never supplies a path or a write capability.
export function studioContext(goal:string, messages:ChatMessage[], currentRun:string) {
    if (requestsStudio(goal)) return true;
    let turns=0;
    for (let i=messages.length-1;i>=0 && turns<4;i--) {
        const message=messages[i];
        if (message.runId===currentRun || message.status==='cancelled') continue;
        if (message.role==='assistant' && message.actions?.some(action=>
            action.title===manifestTool.name || action.title==='studio_assets')) return true;
        if (message.role==='user') {
            if (requestsStudio(message.text)) return true;
            turns++;
        }
    }
    return false;
}
