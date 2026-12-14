import type { ChatMessageAction } from '../../src/contracts.ts';
import { describeAction } from './action-description.ts';

function count(value: number | undefined): value is number {
    return value !== undefined && Number.isSafeInteger(value) && value >= 0;
}

function observedResult(observation: NonNullable<ChatMessageAction['observation']>, en: boolean) {
    const { alreadyApplied, firstLine, lastLine, totalLines, webSourceCount, matches, entries, fileChange, directoryCreated } = observation;
    if (alreadyApplied === true) return en ? 'Already applied' : 'Già applicata';
    if (fileChange === 'created') return en ? 'File created' : 'File creato';
    if (fileChange === 'modified') return en ? 'File modified' : 'File modificato';
    if (fileChange === 'unchanged') return en ? 'File unchanged' : 'File invariato';
    if (directoryCreated === true) return en ? 'Folder created' : 'Cartella creata';
    if (directoryCreated === false) return en ? 'Folder already existed' : 'Cartella già presente';
    if (count(firstLine) && firstLine > 0 && count(lastLine) && firstLine <= lastLine &&
        (totalLines === undefined || count(totalLines) && totalLines >= lastLine)) {
        const range = firstLine === lastLine ? (en ? 'Line ' : 'Riga ') + firstLine
            : (en ? 'Lines ' : 'Righe ') + firstLine + '–' + lastLine;
        return totalLines === undefined ? range : range + (en ? ' of ' : ' di ') + totalLines;
    }
    if (count(webSourceCount)) return webSourceCount + (webSourceCount === 1 ? (en ? ' source' : ' fonte') : (en ? ' sources' : ' fonti'));
    if (count(matches)) return matches + (matches === 1 ? (en ? ' match' : ' corrispondenza') : (en ? ' matches' : ' corrispondenze'));
    if (count(entries)) return entries + (entries === 1 ? (en ? ' entry' : ' voce') : (en ? ' entries' : ' voci'));
}

/** Compact facts for a collapsed step. Never derive counts, successful tests
 * or file changes from a proposal, arbitrary output text or a partial preview. */
export function actionOutcome(action: ChatMessageAction, live: boolean, en: boolean,
    info = describeAction(action, live)): string | undefined {
    const { state, waiting } = info;
    if (action.kind === 'status' || waiting) return;
    const { terminal, observation } = action;
    if (state === 'denied' && !terminal) return en ? 'Not executed' : 'Operazione non eseguita';
    if (state === 'succeeded' && observation && !terminal?.interruption) {
        const result = observedResult(observation, en);
        // A short display excerpt does not imply an incomplete scan.
        if (result) return observation.partial === true ? result + (en ? ' · partial' : ' · parziale') : result;
    }
    const parts: string[] = [];
    if (terminal?.interruption === 'timeout') parts.push(en ? 'Timed out' : 'Tempo scaduto');
    else if (terminal?.interruption === 'cancelled') parts.push(en ? 'Cancelled' : 'Annullato');
    else if (terminal && Number.isSafeInteger(terminal.exitCode)) parts.push((en ? 'Exit code ' : 'Codice di uscita ') + terminal.exitCode);
    if (terminal?.nativeStopConfirmed === true) parts.push(en ? 'Process stopped' : 'Processo terminato');
    if ((terminal ? terminal.outputTruncated : action.outputTruncated) === true)
        parts.push(en ? 'Partial output' : 'Output parziale');
    if (parts.length) return parts.join(' · ');
    if (state === 'uncertain') return en ? 'Check before retrying' : 'Verifica prima di riprovare';
}
