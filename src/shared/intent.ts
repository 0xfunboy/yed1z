import type { MediaType, Project, RequestedMode } from '../contracts.ts';
import { webSearchQuery, type WebSearchHistory } from './web-research.ts';
import { terminalFollowup, workspaceTerminalRequest, type WorkspaceTerminalRequest } from './terminal-request.ts';
import { workspaceLookup, workspaceReferenceText } from './workspace-lookup.ts';
import { splitRequestSteps } from './request-steps.ts';

export type ServiceIntent = 'greeting' | 'thanks' | 'presence' | 'help' | 'status' | 'models' | 'delivery' | 'delivery-guidance';
export interface RequestIntent {
  mode: 'chat' | 'mission';
  kind: 'conversation' | 'work' | 'service';
  reason: string;
  service?: ServiceIntent;
  terminal?: WorkspaceTerminalRequest;
  workspaceInspection?: true;
  mediaRequest?: MediaType;
}

function normalized(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase('it-IT').trim().replace(/[?!.,;:]+$/u, '').replace(/\s+/gu, ' ').trimEnd();
}

function asksForChatOnly(value: string): boolean {
  return /\b(?:solo|soltanto|unicamente|only|just)\s+(?:(?:qui|here)\s+)?(?:in (?:questa |the )?chat|(?:il |the )?(?:codice|code)\s+(?:qui|here|in chat))\b/u.test(value)
    || /\b(?:(?:senza|non) (?:scrivere|creare|modificare|salvare) (?:(?:alcun[ae]?|nessun[ae]?) )?(?:file|cartell[ae])|(?:do not|don't|without) (?:write|create|modify|save|writing|creating|modifying|saving) (?:any )?(?:files|folders|directories))(?=$|[.,;!?])/u.test(value);
}

const greetingPrefix = /^(?:ciao|salve|buongiorno|buonasera|hey|ehi|hello|hi)[,!:.]\s+/u;
const requestPrefix = /^(?:(?:per favore|per piacere|please)[, ]+)?(?:(?:mi )?(?:potresti|puoi|riesci a|vorrei|voglio|ho bisogno di|can you|could you|i want you to|i need you to)\s+)?/u;
const deliveryAction = /^(?:scriv(?:i|imi|ere)|prepara(?:mi|re)?|redig(?:i|ere)|produ(?:ci|cimi|rre)|esporta(?:mi|re)?|consegna(?:mi|re)?|salva(?:mi|re)?|prepare|draft|export|deliver|produce|save|programm(?:a|ami|are)|fammi|crea(?:mi|re)?|realizza(?:mi|re)?|sviluppa(?:mi|re)?|genera(?:mi|re)?|costrui(?:sci|scimi|re)|implement(?:a|are)?|corregg(?:i|ere)|ripara(?:re)?|modifica(?:re)?|aggiorna(?:re)?|aggiung(?:i|ere)|sistema(?:re)?|refactor(?:izza|are)?|write|make|build|create|code|develop|fix|update|add|modify|generate)\b/u;
const directoryAction = /^(?:(?:mi (?:fai|crei|prepari)|fammi|crea(?:mi|re)?|aggiung(?:i|ere)|prepara(?:mi|re)?|make|create|add)(?: me)? (?:(?:un[ao]?|la|le|a|an|the|new|nuov[ae]) )*(?:cartell[ae]|folders?|director(?:y|ies))\b|mkdir\s+\S)/u;

function requestedOutput(value: string): 'inline' | 'workspace' | 'directory' | undefined {
  if (asksForChatOnly(value)) return 'inline';
  const request = value.replace(greetingPrefix, '').replace(requestPrefix, '');
  if (directoryAction.test(request)) return 'directory';
  const action = deliveryAction.exec(request) ?? /^mi (?:scrivi|salvi|modifichi|aggiorni|crei|sistemi)\b/u.exec(request);
  if (!action) return;
  return requestedObject(request.slice(action[0].length).trimStart());
}

function requestedObject(object: string): 'inline' | 'workspace' | undefined {
  if (/^(?:qui in chat|in (?:questa |the )?chat|here in chat|vedere|capire|come funziona|how (?:to|it works))\b/u.test(object)) return 'inline';
  const inlineObject = /^(?:me |for me )?(?:un |uno |una |an? |the |il |lo |la |some )?(?:esempio|example|snippet|pseudocodice|pseudocode|poesia|poem|articolo|article|spiegazione|explanation|riassunto|summary|messaggio|message|email)\b/u;
  const destination = /\b(?:nel|nella|in|to|into|as|under) (?:un |una |il |la |the |a |an? )?(?:workspace|worktree|repository|repo|cartella|directory|file|progetto|project)\b/u;
  const artifact = /\b(?:sof(?:t)?ware|program(?:ma|me)?|app(?:licazione|lication)?|gioco|videogioco|game|sito|website|webapp|tool|strumento|script|engine|motore|component(?:e)?|libreria|library|plugin|pacchetto|package|progetto|project|document[oi]|documents?|documentazione|documentation|relazion[ei]|guide?|guida|report(?:s)?|manual[ei]|manuals?|presentazion[ei]|presentations?|slides?|diagramm[ai]|diagrams?|immagin[ei]|images?|tabelle?|tabella|spreadsheet(?:s)?|allegat[oi]|archivi[oi]|archives?|file|funzione|function|classe|class|codice|code|correzione|bug|patch|workspace|worktree|repo(?:sitory)?)\b/u;
  const filename = /(?:^|\s|`)[\w./-]+\.(?:[cm]?[jt]sx?|[ch](?:pp)?|py|rs|go|java|kt|sh|json|toml|ya?ml|md|html|css|sql|txt|rst|csv|pdf|docx|xlsx|pptx|odt|ods|png|jpe?g|webp|svg|glb|mp4|ogv|zip)\b/u;
  const format = /\b(?:in|formato|as|format) (?:un |una |an? )?(?:pdf|docx|xlsx|pptx|odt|ods|csv|markdown|html|zip|svg|png)\b/u;
  if (format.test(object) || /^(?:(?:un|uno|una|il|lo|la|an?|the) )?(?:pdf|docx|xlsx|pptx|odt|ods|csv|zip|png|svg)\b/u.test(object)) return 'workspace';
  if (inlineObject.test(object) && !destination.test(object) && !filename.test(object)) return 'inline';
  if (artifact.test(object) || destination.test(object) || filename.test(object) || /^(?:readme|license|dockerfile|makefile|procfile|changelog)\b/u.test(object)) return 'workspace';
}

function requestedTurnOutput(value: string): ReturnType<typeof requestedOutput> {
  if (asksForChatOnly(value)) return 'inline';
  const outputs = splitRequestSteps(value).map(requestedOutput);
  if (outputs.includes('workspace')) return 'workspace';
  if (outputs.includes('directory')) return 'directory';
  return outputs[0];
}

/** Separate a request for an in-chat asset from a workspace deliverable.
 * The registry, never this classification, determines generator access. */
function requestedChatAsset(value: string, media: boolean | MediaType[], projectFile = false): MediaType | undefined {
  const request = value.replace(greetingPrefix, '').replace(requestPrefix, '');
  const action = /^(?:mi (?:crei|generi|fai)|crea(?:mi|re)?|genera(?:mi|re)?|fammi|disegna(?:mi|re)?|realizza(?:mi|re)?|modifica(?:mi|re)?|generate|create|make|draw|edit|aggiungi|add|trasforma|transform|converti|convert|turn)\s+/u.exec(request);
  const exporting=/^(?:esporta|export)\s+/u.exec(request);
  if (!action&&!exporting) return;
  // A location or a separate workspace instruction still controls delivery.
  if (!projectFile && (/\b(?:workspace|worktree|cartell[ae]|directories|directory|folders?|repo(?:sitory)?|files?|salva(?:l[aoie])?|save|svg)\b|[\w.-]+\.(?:png|jpe?g|webp|svg|glb|mp4|ogv|tsx?|jsx?|py|html|css|json|md)\b/u.test(request) ||
      /\b(?:nel|nella|dentro|in|into|inside|under) (?:(?:il|la|mio|mia|quest[oa]|the|my|this) )*(?:progetto|project)\b/u.test(request))) return;
  if (splitRequestSteps(request).slice(1).some(step=>
      !(projectFile && /^(?:salva(?:l[aoie])?|save|export|esporta(?:l[aoie])?)\b/u.test(step)) &&
      (requestedOutput(step)||asksToInspectWorkspace(step)))) return;
  let object = request.slice((action??exporting!)[0].length);
  const unreal=/^(?:un |il |an? |the )?(?:(?:progetto|project|starter|gioco|game)(?: per| for| in)? )?(?:ue5|unreal(?: engine)?(?: 5(?:\.8)?)?)(?: (?:starter|source|sorgente|game|project|zip|di esempio|di base|demo))*[.!?]?$/u;
  if (!/^(?:modifica|edit|aggiungi|add|trasforma|transform|converti|convert|turn) /u.test(request)&&unreal.test(object))return 'scene.unreal';
  if(exporting)return;
  const convert = /^(?:trasforma|transform|converti|convert|turn) /u.test(request);
  if (convert) {
    const target = /^(?:quest[ao]|la|l['’]|un[ao]?|this|the|an?)?\s*(?:immagine|foto|image|photo|picture)(?:\s+(?:png|jpe?g|webp))?\s+(?:in|into|to)\s+/u.exec(object);
    if (!target) return;
    object = object.slice(target[0].length);
  }
  // Match the requested output. In “a game with textures” the game comes
  // first, while “a texture for a game” names the intended use afterwards.
  const match = /\b(?:immagin[ei]|images?|textures?|mesh(?:es)?|modell[oi] 3d|3d models?|videos?|rigging|rig|illustrazion[ei]|illustrations?|ritratt[oi]|portraits?|foto|photos?|loghi|logos?|icon[ae]|icons?|sprites?)\b/u.exec(object);
  const subject = match?.[0];
  if (/^(?:aggiungi|add) /u.test(request) && !subject?.startsWith('rig')) return;
  const prefix = object.slice(0,match?.index);
  if (requestedObject(prefix.trim()) || /\b(?:esempio|example|tutorial|prompt|procedura|procedure|pagina|galleri[ae]|gallery|visualizzatore|viewer|player|editor|carosello|carousel|gestore|manager|api|react|webapp)\b/u.test(prefix)) return;
  // In a list of destinations, “and game/assets/…” is a path, not a second deliverable.
  if (/\b(?:e|and) (?:(?:un[ao]?|il|lo|la|the|an?) |un['’])?(?:apps?|sito|website|pagina|gioco|game|document[oi]|report|software|programma|scripts?|library|plugin|presentazione|presentation)\b(?![/\\])/u.test(object)) return;
  if (match && /^[- ](?:players?|viewers?|galler(?:y|ies)|editors?|carousel|uploader|converter|generator|manager|browser|tool|scripts?|code|games?|apps?|component|library|plugin|website|software|api|tutorial|prompt)\b/u.test(object.slice(match.index+match[0].length))) return;
  // An explicitly selected generator can supply the missing medium in
  // “Create a sunset”. It never overrides a named workspace deliverable.
  if (!subject) return !convert && Array.isArray(media) && !requestedTurnOutput(value) ? media[0] : undefined;
  if (Array.isArray(media) && media.length===1) {
    if (subject.startsWith('video') && media[0]?.startsWith('shot.')) return media[0];
    if ((subject.includes('3d') || subject.startsWith('rig') || subject.startsWith('mesh')) &&
        (media[0]==='mesh.prepare' || media[0]==='character.animate')) return media[0];
  }
  if (subject.startsWith('texture')) return 'image.texture';
  if (subject.startsWith('video')) return 'video.generate';
  if (subject.startsWith('rig')) return 'rig.auto';
  if (subject.startsWith('mesh') || subject.includes('3d')) return 'mesh.from_image';
  return /^(?:modifica|edit)/u.test(request) ? 'image.edit' : 'image.generate';
}

/** Classify the required artifact without granting generator or workspace permissions. */
export function requestedMediaOutput(text:string) {
  return requestedChatAsset(normalized(text),true,true);
}

/** A successful run for a workspace deliverable must include evidence. */
export function requestsSoftwareDelivery(text: string): boolean {
  return requestedTurnOutput(normalized(text)) === 'workspace';
}

export function requestsWorkspaceChange(text: string): boolean {
  const output = requestedTurnOutput(normalized(text));
  return output === 'workspace' || output === 'directory';
}

export function canVerifyWorkspacePaths(text: string, project: Pick<Project, 'workspaceIsolation' | 'deploymentRecipeId' | 'releaseProfile'>, isolation = project.workspaceIsolation): boolean {
  return isolation !== 'git-worktree' && !project.deploymentRecipeId && !project.releaseProfile && requestsWorkspaceChange(text);
}

/** A single relative directory with an unambiguous name, without other work. */
export function simpleDirectoryRequest(text: string): string | undefined {
  const request = text.trim().replace(/\s+/gu, ' ');
  const match = /^(?:(?:ciao|hello)[,!]\s+)?(?:(?:crea(?:mi)?|fammi|mi (?:fai|crei)) (?:una |la )?(?:cartella|folder) (?:vuota )?(?:chiamata |di nome )?|(?:create|make) (?:an? |the )?(?:empty )?(?:directory|folder) (?:named )?)[`"']?([a-z0-9](?:[a-z0-9_.-]{0,118}[a-z0-9_-])?)[`"']?(?: (?:qui|nel (?:workspace|progetto)|nella cartella del progetto|here|in the (?:workspace|project)))?[.!?]*$/iu.exec(request);
  return match?.[1];
}

export function asksForAllDeliveries(text: string): boolean {
  const value = normalized(text);
  return /^(?:(?:per favore|please)[, ]+)?(?:dammi|mostrami|mandami|fammi scaricare|scarica|elenca|riepiloga|dove (?:sono|trovo|posso scaricare)|show(?: me)?|download|list|give me|where (?:are|can i download)) (?:tutt[ie] (?:i |gli |le )?|all (?:the )?)(?:documenti|file|artefatti|allegati|consegne|document[s]?|files|artifacts|deliverables)(?: (?:finali|generati|prodotti|consegnati|della (?:conversazione|chat)|di (?:questa|questa conversazione|questa chat)|from (?:this|the) (?:conversation|chat)|in (?:this|the) (?:conversation|chat)))*$/u.test(value);
}
function asksForDeliveryReceipt(value: string): boolean {
  if (asksForAllDeliveries(value)) return true;
  if (/^(?:dove (?:lo|li|la|le) scarico|dove posso scaricar(?:lo|li|la|le)|where can i download it|(?:dammi|mandami|mostrami) (?:il|i) link (?:per scaricare|di download) (?:il |la |i |gli |del |della |dei |degli )?(?:progetto|software|gioco|file|artefatti))$/u.test(value)) return true;
  const location = /^(?:dove (?:sta|sono|si trova(?:no)?|trovo|lo trovo|posso scaricare|hai (?:messo|salvato)|è)|dov['’]è|where (?:is|are|can i (?:find|download)|did you (?:put|save))|where['’]s)\s+/u;
  if (!location.test(value)) return false;
  return /\b(?:che (?:mi )?(?:avevi|hai) (?:promesso|creato|scritto|consegnato|preparato|generato)|you (?:promised|created|built|wrote|delivered|generated))\b/u.test(value)
    || /^(?:(?:il|i|la|gli|lo|the)\s+|l['’])?(?:(?:my|our|mio|mia)\s+)?(?:file|files|documenti|documento|document|documents|guida|relazione|report|progetto|programma|software|gioco|artefatto|artefatti|consegna|risultato|zip|download|project|program|game|artifact|artifacts|deliverable|build)(?: (?:finale|generati|generato|creati|creato|promesso|promessi))?$/u.test(value.replace(location, ''));
}

function asksToInspectWorkspace(value: string): boolean {
  const request = workspaceReferenceText(value).trim().replace(greetingPrefix, '').replace(requestPrefix, '');
  const inspect = /^(?:(?:mi )?(?:leggi|leggimi|apri|aprimi|analizza|ispeziona|esamina|elenca|mostra(?:mi)?|cerc(?:a|ami|hi)|controlla|review|read|open|inspect|analyze|list|show|find)\s+|(?:cosa (?:c['’]è|vedi|contiene)|qual[ei] file (?:ci sono|vedi|trovi)|what(?:'s| is) (?:in|inside)|what files (?:are|do you see))\s+)/u;
  const question = /^(?:dove (?:viene|sono|si trova|è)|come (?:funziona|viene)|spiegami|where (?:is|are|does)|how (?:does|is)|explain)\b/u;
  const isQuestion = !inspect.test(request);
  if (isQuestion && !question.test(request)) return false;
  const object = request.replace(inspect, '');
  const scope = /\b(?:workspace|worktree|cartella di lavoro|(?:del|nel|dentro il|in questo|nel nostro) (?:progetto|repo(?:sitory)?)|(?:this|the|our) (?:repo(?:sitory)?|codebase|project)|(?:questa|this) (?:cartella|directory|folder))\b/u;
  const filename = /(?:^|[\s\x60"'\/])[-\w.]+\.(?:[cm]?[jt]sx?|py|go|rs|md|mdx|txt|json|ya?ml|toml|ini|cfg|conf|html|css|sql|sh|java|cpp|h)\b/u;
  if (isQuestion) {
    // A project explanation can use the conversation alone. File questions name a
    // concrete file or explicitly locate the subject inside the working copy.
    const location = /\b(?:in (?:this|the|our) (?:workspace|worktree|folder|repository|repo|project|codebase)|(?:in quest[oa]|nel|nella|dentro (?:il|la)) (?:workspace|worktree|repo(?:sitory)?|progetto|cartella))\b/u;
    return filename.test(object) || location.test(object);
  }
  return scope.test(object) || filename.test(object) || /^(?:(?:il|the) )?(?:dockerfile|makefile|readme)\b/u.test(object);
}

/** Conservative, deterministic dispatch. This module is shared with the UI.
 * It selects a workflow, never grants tool or deployment permissions. */
export function classifyRequest(text: string, options: { mode?: RequestedMode; attachmentCount?: number; explicitModel?: boolean; webSearch?: boolean; webHistory?: WebSearchHistory; serverConversation?: boolean; workspaceTools?: boolean; media?: boolean | MediaType[] } = {}): RequestIntent {
  const terminal = workspaceTerminalRequest(text);
  if (terminal?.kind === 'trash') return {mode:'chat',kind:'work',terminal,reason:'Richiesta di spostare una voce nel cestino della cartella di lavoro.'};
  if (options.mode === 'mission') return { mode: 'mission', kind: 'work', reason: 'Squadra selezionata esplicitamente.' };
  const value = normalized(text);
  const mediaRequest = options.media && !terminal && requestedChatAsset(value,options.media);
  if (mediaRequest) return {mode:'chat',kind:'work',mediaRequest,reason:'Generazione nella conversazione con il modello selezionato.'};
  // The generation tool belongs to direct chat. Preserve it in Auto when the
  // requested deliverable is the asset itself and workspace tools are available.
  if (options.workspaceTools && options.media && !terminal && !asksForChatOnly(value) &&
      /\b(?:salva(?:l[aoie])?|save|esporta(?:l[aoie])?|export|workspace|cartella|folder|progetto|project|repo(?:sitory)?)\b|\.(?:png|glb|mp4|ogv)\b/u.test(value) &&
      requestedChatAsset(value,options.media,true))
    return {mode:'chat',kind:'work',reason:'Generazione e salvataggio nella cartella associata.'};
  if (options.serverConversation && options.webSearch !== true && workspaceLookup(text))
    return {mode:'chat',kind:'work',workspaceInspection:true,reason:'Consultazione dei file del server della conversazione.'};
  if (!options.attachmentCount && value.length < 160) {
    if (asksForDeliveryReceipt(value)) return { mode: 'chat', kind: 'service', service: 'delivery', reason: 'Richiesta della consegna registrata nella conversazione.' };
    const patterns: Array<[ServiceIntent, RegExp]> = [
      ['greeting', /^(?:(?:ciao|salve|buongiorno|buonasera|hey|ehi|hello|hi)(?: yed1z)?(?:[,! ]+)?(?:come (?:stai|va)|how are you)?|come (?:stai|va)|how are you)$/u],
      ['thanks', /^(?:grazie(?: mille| di tutto)?|thank you|thanks|perfetto grazie)$/u],
      ['presence', /^(?:ci sei|sei (?:qui|online|disponibile)|are you there|are you online)$/u],
      ['help', /^(?:aiuto|help|cosa (?:puoi|sai) fare|come funzioni|what can you do)$/u],
      ['status', /^(?:a che punto (?:sei|siamo)|stato(?: della missione| dei lavori| degli agenti)?|come procede|che cosa stai facendo|cosa stai facendo|status|what are you working on)$/u],
      ['models', /^(?:(?:quali|che) modelli (?:hai|ci sono|sono disponibili|sono liberi|(?:ho|hai) a disposizione|posso usare)|modelli disponibili|(?:which|what) models (?:are available|can i use))$/u]
    ];
    for (const [service, pattern] of patterns) {
      if (!pattern.test(value)) continue;
      if (options.mode === 'chat' && options.explicitModel && (service === 'greeting' || service === 'thanks' || service === 'presence'))
        return { mode: 'chat', kind: 'conversation', reason: 'Conversazione con il modello selezionato.' };
      return { mode: 'chat', kind: 'service', service, reason: 'Risposta diretta del servizio: nessuna inferenza o esecuzione.' };
    }
  }
  if (options.webSearch !== true && workspaceLookup(text))
    return {mode:'chat',kind:'work',workspaceInspection:true,reason:'Consultazione dei file della cartella associata.'};
  const search = webSearchQuery(text, undefined, options.webHistory);
  if (search || options.webSearch === true) {
    const followup = terminalFollowup(text);
    if (followup && (webSearchQuery(followup.prefix, undefined, options.webHistory) || options.webSearch === true)) return {
      mode: 'chat', kind: 'work', terminal: followup.terminal, reason: 'Ricerca sul web e lavoro nel terminale della cartella associata.'
    };
    const steps = splitRequestSteps(value);
    const workspaceSteps = search ? steps.filter(step => !webSearchQuery(step, undefined, options.webHistory)) : steps;
    const asksForWorkspace = workspaceSteps.some(step => {
      const output = requestedOutput(step);
      return output === 'workspace' || output === 'directory' || workspaceTerminalRequest(step)?.kind === 'recipe';
    });
    if (asksForWorkspace && options.mode !== 'chat') return { mode: 'mission', kind: 'work', reason: options.webSearch === false
      ? 'Richiesta di lavorare nella cartella associata.' : 'Ricerca sul web e lavoro nella cartella associata.' };
    if (asksForWorkspace) return options.workspaceTools
      ? {mode:'chat',kind:'work',reason:'Ricerca e azioni nel workspace attraverso gli strumenti autorizzati.'}
      : { mode: 'chat', kind: 'service', service: 'delivery-guidance', reason: 'Indica come avviare un lavoro nel workspace.' };
    if (workspaceSteps.some(asksToInspectWorkspace)) return {
      mode:'chat', kind:'work', workspaceInspection:true, reason:'Ricerca e consultazione dei file della cartella associata.'
    };
    if (options.webSearch !== false) return { mode: 'chat', kind: 'conversation', reason: 'Ricerca sul web e risposta in chat.' };
  }
  if (terminal) return { mode: 'chat', kind: 'work', terminal, reason: 'Richiesta di lavorare nel terminale della cartella associata.' };
  const output = requestedTurnOutput(value);
  if (output !== 'workspace' && output !== 'directory' && splitRequestSteps(value).some(asksToInspectWorkspace))
    return { mode:'chat', kind:'work', workspaceInspection:true, reason:'Consultazione dei file della cartella associata.' };
  if (options.mode === 'chat') {
    if (output === 'workspace' || output === 'directory') return options.workspaceTools
      ? {mode:'chat',kind:'work',reason:'Azioni nella cartella associata con il modello selezionato.'}
      : { mode: 'chat', kind: 'service', service: 'delivery-guidance', reason: 'Indica come avviare un lavoro nel workspace.' };
    return { mode: 'chat', kind: 'conversation', reason: 'Conversazione selezionata esplicitamente.' };
  }
  if (output === 'inline') return { mode: 'chat', kind: 'conversation', reason: 'Risposta richiesta in chat.' };
  if (output === 'directory') return { mode: 'mission', kind: 'work', reason: 'Richiesta di creare una cartella nel workspace.' };
  if (output === 'workspace') return { mode: 'mission', kind: 'work', reason: 'Richiesta di creare o modificare un artefatto nel workspace.' };
  const configChange = /^(?:cambi(?:a|are)|sostituisc(?:i|imi)|sostituire)\s+(?:(?:un|il|lo|i|la|le)\s+)?(?:file|configurazione|config|impostazion[ei])\b/u;
  if (configChange.test(value.replace(requestPrefix, ''))) return { mode: 'mission', kind: 'work', reason: 'Richiesta di modificare un file o una configurazione.' };
  const directive = /^(?:(?:per favore|per piacere|please)\s+)?(?:(?:puoi|potresti|riesci a|can you|could you)\s+)?(?:implement(?:a|are)?|crea(?:mi|re)?|realizza(?:re)?|sviluppa(?:re)?|corregg(?:i|ere)|sistema(?:re)?|ripara(?:re)?|aggiorna(?:re)?|rifai|riprogetta(?:re)?|refactor(?:izza|are)?|aggiung(?:i|ere)|rimuov(?:i|ere)|modifica(?:re)?|esegui|testa|rilascia|pubblica|distribuisci|deploy|build|fix|create|develop|update|add|remove|ship)\b/u;
  const desiredWork = /^(?:voglio|vorrei|ho bisogno di)\s+(?:che tu\s+)?(?:creare|realizzare|sviluppare|implementare|correggere|aggiornare|rifare|riprogettare|rilasciare)\b/u;
  if (directive.test(value) || desiredWork.test(value)) return { mode: 'mission', kind: 'work', reason: 'Richiesta esplicita di modifica o esecuzione.' };
  return { mode: 'chat', kind: 'conversation', reason: 'Domanda o conversazione: una risposta, senza pianificazione della squadra.' };
}
