/** Display only a clearly separated conclusion from older local replies.
 * No transcript is rewritten and ambiguous messages stay intact. */
export function legacyConclusion(text: string): string | undefined {
  if (!/\r?\n\r?\n/u.test(text) || !/^(?:Progress|Aggiornamento):[ \t]/imu.test(text)) return;
  const markers = text.matchAll(/\r?\n\r?\n(?=(?:Fatto|Completato|Done|Completed)[.!](?:\s|$)|(?:Risposta finale|Final answer):[ \t])/giu);
  const boundary = markers.next().value;
  if (!boundary || !markers.next().done) return;
  const offset = boundary.index + boundary[0].length;
  const journal = text.slice(0,offset);
  const answer = text.slice(offset);
  // Avoid examples, code, headings belonging to a report, or ambiguous
  // boundaries in an answer that itself explains the progress protocol.
  if (/^(?: {0,3}(?:[#>]|~~~|```)| {4}|\t)/mu.test(journal) ||
      !/^#{1,4} +\S/mu.test(answer) || /^(?:Progress|Aggiornamento):/imu.test(answer)) return;
  const notes = journal.split(/\r?\n\r?\n/u).filter(block=>/^(?:Progress|Aggiornamento):[ \t]+\S/imu.test(block));
  if (notes.length < 2) return;
  return answer;
}
