import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { access, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir, hostname } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { claudeModelVersion } from '../../src/shared/team-models.ts';
import type { ClaudeHostStatus } from '../../web/api.ts';

const exec = promisify(execFile);
const claudeOverrides = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY',
];
const codexOverrides = ['OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL'];
const codexConfig = ['-c', 'forced_login_method="chatgpt"', '-c', 'model_provider="openai"'];
type PersonalCli = 'claude' | 'codex';
// The Remote SSH terminal backend can merge its environment even with strictEnv.
// Filter it again in the PTY, then give the official CLI the terminal directly.
const runInTerminal = `
const { spawn } = require('node:child_process');
const [executable, model, options] = process.argv.slice(1);
const { overrides, args } = JSON.parse(options);
const denied = new Set(overrides);
const env = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => !denied.has(name.toUpperCase())));
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(executable, [...args, ...(model ? ['--model', model] : [])], { stdio: 'inherit', env });
child.on('error', () => { console.error('Unable to start the CLI.'); process.exitCode = 1; });
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
`;

async function findCli(cli: PersonalCli, name: string): Promise<string> {
  const executable = process.platform === 'win32' ? `${cli}.exe` : cli;
  const directories = [...(process.env.PATH ?? '').split(path.delimiter), path.join(homedir(), '.local', 'bin')];
  for (const directory of new Set(directories.filter(entry => path.isAbsolute(entry)))) {
    const candidate = path.join(directory, executable);
    try {
      await access(candidate, constants.X_OK);
      if ((await stat(candidate)).isFile()) return candidate;
    } catch { /* Continue with the next executable on this host. */ }
  }
  throw new Error(`Installa ${name} sulla macchina collegata a VS Code e riprova.`);
}

function personalEnvironment(overrides: readonly string[]): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (overrides.includes(key.toUpperCase())) delete env[key];
  return env;
}

async function claudeLoginStatus(executable: string, cwd: string, env: NodeJS.ProcessEnv): Promise<ClaudeHostStatus> {
  const result = await exec(executable, ['auth', 'status', '--json'],
    { cwd, env: { ...env, NO_COLOR: '1' }, timeout: 8000, maxBuffer: 64 * 1024 })
    .catch((error: unknown) => ({ stdout: (error as { stdout?: string } | undefined)?.stdout ?? '', failed: true }));
  try {
    const status = JSON.parse(result.stdout);
    if (status.loggedIn === false) return 'sign-in-required';
    if (status.loggedIn === true && (status.authMethod !== 'claude.ai' || status.apiProvider !== 'firstParty')) return 'sign-in-required';
    if (status.loggedIn === true && !('failed' in result)) return 'signed-in';
  } catch { /* An unsupported or unavailable status command is not proof of sign-in. */ }
  return 'unknown';
}

export async function claudeHostStatus(): Promise<ClaudeHostStatus> {
  if (!vscode.workspace.isTrusted) return 'workspace-untrusted';
  let executable: string;
  try { executable = await findCli('claude', 'Claude Code'); }
  catch { return 'not-installed'; }
  return claudeLoginStatus(executable, homedir(), personalEnvironment(claudeOverrides));
}

export async function openClaudeSignIn(): Promise<void> {
  if (!vscode.workspace.isTrusted) throw new Error('Rendi attendibile la cartella in VS Code per accedere a Claude Code.');
  const executable = await findCli('claude', 'Claude Code');
  showPersonalTerminal('Claude Code · Accesso', homedir(), executable, claudeOverrides, ['auth', 'login', '--claudeai']);
}

export async function openPersonalCli(cli: PersonalCli, modelId?: unknown, remoteControl = false): Promise<boolean> {
  const claude = cli === 'claude';
  const name = claude ? 'Claude Code' : 'Codex';
  const model = claude ? typeof modelId === 'string' ? claudeModelVersion(modelId)?.upstreamId : undefined
    : typeof modelId === 'string' && /^[a-z0-9][a-z0-9._-]{0,119}$/u.test(modelId) ? modelId : undefined;
  if (modelId !== undefined && !model) throw new Error(`Modello ${name} non valido.`);
  if (!vscode.workspace.isTrusted) throw new Error(`Rendi attendibile la cartella in VS Code per aprire ${name}.`);
  const folders = (vscode.workspace.workspaceFolders ?? []).filter(folder => ['file', 'vscode-remote'].includes(folder.uri.scheme));
  const active = vscode.window.activeTextEditor?.document.uri;
  const activeFolder = active && vscode.workspace.getWorkspaceFolder(active);
  const folder = folders.find(entry => entry === activeFolder) ?? folders[0];
  if (!folder && vscode.workspace.workspaceFolders?.length) throw new Error('Apri una cartella della macchina collegata a VS Code.');
  const cwd = await realpath(folder?.uri.fsPath ?? homedir());
  if (!(await stat(cwd)).isDirectory()) throw new Error('La cartella di VS Code non è disponibile.');
  const executable = await findCli(cli, name);
  const overrides = claude ? claudeOverrides : codexOverrides;
  const args = claude ? (remoteControl ? ['--remote-control'] : []) : codexConfig;
  const env = personalEnvironment(overrides);
  let subscription = false;
  if (claude) subscription = await claudeLoginStatus(executable, cwd, env) === 'signed-in';
  else try {
    const { stdout, stderr } = await exec(executable, [...args, 'login', 'status'],
      { cwd, env: { ...env, NO_COLOR: '1' }, timeout: 8000, maxBuffer: 64 * 1024 });
    subscription = [stdout.trim(), stderr.trim()].includes('Logged in using ChatGPT');
  } catch { /* The CLI reports a missing login as a failed command. */ }
  if (!subscription) throw new Error(`Accedi con il tuo abbonamento su questa macchina usando ${claude ? 'claude auth login' : 'codex login'}, poi riprova.`);
  const launch = remoteControl ? 'Avvia Controllo remoto' : `Apri ${name}`;
  const billing = claude ? 'Uso incluso: mantieni disattivato l’utilizzo extra nel tuo account Claude.'
    : 'Quote, crediti e ricarica seguono le impostazioni del profilo ChatGPT attivo in questo terminale.';
  const remoteDetail = remoteControl ? 'Claude Code resta in esecuzione qui. Per continuare nel browser, apri il collegamento claude.ai mostrato nel terminale.' : undefined;
  if (await vscode.window.showInformationMessage(remoteControl ? 'Avviare Claude Code con Controllo remoto?' : `Aprire ${name} con la tua sessione personale?`, {
    modal: true, detail: [[model, hostname(), cwd].filter(Boolean).join(' · '), remoteDetail, billing].filter(Boolean).join('\n\n'),
  }, launch) !== launch) return false;

  showPersonalTerminal(remoteControl ? 'Claude Code · Controllo remoto' : `${name} · Abbonamento`, folder?.uri ?? cwd, executable, overrides, args, model);
  return true;
}

function showPersonalTerminal(name: string, cwd: string | vscode.Uri, executable: string, overrides: readonly string[], args: string[], model = ''): void {
  const terminal = vscode.window.createTerminal({
    name, cwd,
    shellPath: process.execPath, shellArgs: ['-e', runInTerminal, '--', executable, model, JSON.stringify({ overrides, args })],
    strictEnv: true, isTransient: true,
    env: { ...personalEnvironment(overrides), ELECTRON_RUN_AS_NODE: '1', TERM: 'xterm-256color', COLORTERM: 'truecolor' },
  });
  terminal.show();
}
