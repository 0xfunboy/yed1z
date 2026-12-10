export type TerminalInspection = 'directory' | 'disk-space' | 'entries';
export type WorkspaceTerminalRequest =
  | { kind: 'inspect'; inspection: TerminalInspection }
  | { kind: 'trash'; path: string; entryKind: 'file' | 'directory' }
  | { kind: 'recipe'; command: string; tests?: boolean };

/** Match explicit requests for the workspace terminal. The result is a lookup
 * key for a configured command, never an executable shell expression. */
export function workspaceTerminalRequest(text: string): WorkspaceTerminalRequest | undefined {
  const prompt = text.trim();
  if (!prompt || prompt.length > 1000) return;
  const simple = prompt.replace(/[?.!]+$/u, '').trim();
  const trash = /^(?:(?:per favore|please)[, ]+)?(?:(?:puoi|potresti|can you|could you)\s+)?(?:elimina|cancella|rimuovi|delete|remove)\s+(?:(?:il|la|the)\s+)?(file|cartella|directory|folder)\s+(?:\x60([^\x60]+)\x60|"([^"]+)"|'([^']+)'|([^\s]+))(?:\s+(?:qui|here|nel workspace|in the workspace))?$/iu.exec(simple);
  const entry = trash && (trash[2] ?? trash[3] ?? trash[4] ?? trash[5]);
  if (trash && entry && !/[\x00-\x1f\x7f*?<>|]/u.test(entry))
    return {kind:'trash',path:entry,entryKind:trash[1]?.toLowerCase() === 'file' ? 'file' : 'directory'};
  if (/^(?:quale (?:cartella|directory|workspace) (?:stai usando|è attiv[ao])|in che (?:cartella|directory) (?:sei|stai lavorando)|what is (?:the |your )?(?:current|working) (?:directory|folder)|which (?:directory|folder) are you (?:in|working in))$/iu.test(simple))
    return { kind: 'inspect', inspection: 'directory' };
  if (/^(?:(?:dimmi|mostrami|controlla|verifica|tell me|show me|check)\s+)?(?:(?:quanto |lo )?spazio (?:libero|disponibile) (?:su disco|sul disco)(?: (?:resta|c['’]è|ha la macchina|ho))?|(?:how much |the )?(?:free|available) disk space(?: (?:is left|is available))?)(?: (?:sulla macchina|sul server|del workspace|nel workspace|in the workspace|on this machine|on this server))?$/iu.test(simple))
    return { kind: 'inspect', inspection: 'disk-space' };
  if (/^(?:quanto spazio (?:su )?disco (?:libero|disponibile) (?:ha la macchina|c['’]è|rimane)|how much disk space is (?:free|available))$/iu.test(simple))
    return { kind: 'inspect', inspection: 'disk-space' };

  const match = /^(?:(?:per favore|please)[, ]+)?(?:(?:puoi|potresti|riesci a|can you|could you)\s+)?(?:(?:esegui(?:re)?|lancia(?:re)?|run|execute)(?:\s+(?:da terminale|nel terminale|in the terminal))?\s+(?:(?:il comando|the command)\s+)?|(?:terminal|terminale)\s*:\s*)(.+)$/isu.exec(prompt);
  const supplied = (match?.[1] ?? prompt).trim()
    .replace(/\s+(?:da terminale|nel terminale|nel workspace|nel progetto|nella cartella del progetto|in the terminal|in the workspace|in the project)[?.!]*$/iu, '');
  const command = supplied.replace(/^\x60([^\x60]+)\x60[?.!]?$/u, '$1').trim();
  if (/^(?:ls(?: -1)?|dir)(?: \.)?[?!]?$/iu.test(command)) return { kind:'inspect', inspection:'entries' };
  if (/^pwd[?!]?$/iu.test(command)) return { kind: 'inspect', inspection: 'directory' };
  if (/^df(?:\s+-h)?(?:\s+\.)?[?!]?$/iu.test(command)) return { kind: 'inspect', inspection: 'disk-space' };
  const bareDevelopmentCommand = /^(?:(?:npm|pnpm|yarn|bun) (?:test|run [\w:-]+)|cargo test|go test \.\/\.\.\.|pytest|make test)$/u.test(command);
  if ((!match && !bareDevelopmentCommand) || /[\r\n\x00]/u.test(command)
      || /^(?:(?:una?|the|a|an) (?:ricerca|search|check)|un controllo|a test)\b/iu.test(command)) return;
  if (/^(?:i test|the tests|tests)(?: (?:del progetto|del workspace|for this project|for this workspace))?[?.!]*$/iu.test(command))
    return { kind: 'recipe', command, tests: true };
  const explicitTerminal = /^(?:terminal|terminale)\s*:|\b(?:il comando|the command|da terminale|nel terminale|in the terminal)\b/iu.test(prompt)
    || supplied.startsWith('\x60');
  const commandSyntax = /^[\w./-]+$/u.test(command)
    || /^(?:(?:git|npm|pnpm|yarn|bun|cargo|go|pytest|python3?|node|make|docker|kubectl|curl|wget|df|du|ls|cat|stat|echo|printf|rm|mkdir|touch|uname|systemctl)\s|[\w./-]+\s+[-|&;])/u.test(command);
  if (!explicitTerminal && !commandSyntax) return;
  return { kind: 'recipe', command };
}

export function terminalFollowup(text: string): { prefix: string; terminal: WorkspaceTerminalRequest } | undefined {
  const parts = /^(.*?)\s+(?:e poi|poi|quindi|and then|then)\s+(.+)$/isu.exec(text.trim());
  if (!parts) return;
  const terminal = workspaceTerminalRequest(parts[2]!);
  if (terminal && terminal.kind !== 'trash') return { prefix: parts[1]!, terminal };
}
