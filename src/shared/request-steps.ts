// Keep conjunctions inside a subject, for example "React e Vue". Split only
// at the start of another instruction, and leave the instruction itself intact.
const nextInstruction = /(?:[.!?;,]\s+(?:(?:e|and)\s+)?(?:(?:poi|then|quindi)\s+)?|\s+(?:(?:e|and)(?:\s+(?:poi|then))?|poi|quindi|then)\s+)(?=(?:cerca|cercami|trova|consulta|vedi|guarda|migliora|implementa|correggi|sistema|dimmi|spiegami|riassumi|confronta|leggi|apri|ispeziona|elenca|scrivi|salva|crea|prepara|redigi|genera|aggiungi|aggiorna|modifica|esegui|lancia|avvia|testa|search|find|look up|check|fix|implement|tell me|explain|summarize|compare|read|open|inspect|list|write|save|create|prepare|draft|generate|add|update|edit|run|execute|test)\b)/iu;

export function splitRequestSteps(text: string): string[] {
  return text.split(nextInstruction);
}
