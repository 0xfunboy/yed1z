import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { access, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir, hostname } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { claudeSubscriptionModels } from '../../src/shared/team-models.ts';

const exec = promisify(execFile);
const billingOverrides = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY',
];
// The Remote SSH terminal backend can merge its environment even with strictEnv.
// Filter it again in the PTY, then give Claude Code the terminal directly.
const runInTerminal = `
const { spawn } = require('node:child_process');
const [executable, model, ...overrides] = process.argv.slice(1);
const denied = new Set(overrides);
const env = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => !denied.has(name.toUpperCase())));
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(executable, model ? ['--model', model] : [], { stdio: 'inherit', env });
child.on('error', () => { console.error('Unable to start Claude Code.'); process.exitCode = 1; });
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
`;

async function findClaude(): Promise<string> {
  const executable = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const directories = [...(process.env.PATH ?? '').split(path.delimiter), path.join(homedir(), '.local', 'bin')];
  for (const directory of new Set(directories.filter(entry => path.isAbsolute(entry)))) {
    const candidate = path.join(directory, executable);
    try {
      await access(candidate, constants.X_OK);
      if ((await stat(candidate)).isFile()) return candidate;
    } catch { /* Continue with the next executable on this host. */ }
  }
  throw new Error('Installa Claude Code sulla macchina collegata a VS Code e riprova.');
}

export async function openClaudeSubscription(modelId?: unknown): Promise<boolean> {
  const model = claudeSubscriptionModels.find(item => item.id === modelId);
  if (modelId !== undefined && !model) throw new Error('Modello Claude Code non valido.');
  if (!vscode.workspace.isTrusted) throw new Error('Rendi attendibile la cartella in VS Code per aprire Claude Code.');
  const folders = (vscode.workspace.workspaceFolders ?? []).filter(folder => ['file', 'vscode-remote'].includes(folder.uri.scheme));
  const active = vscode.window.activeTextEditor?.document.uri;
  const activeFolder = active && vscode.workspace.getWorkspaceFolder(active);
  const folder = folders.find(entry => entry === activeFolder) ?? folders[0];
  if (!folder) throw new Error('Apri la cartella del progetto in questa finestra di VS Code.');
  const cwd = await realpath(folder.uri.fsPath);
  if (!(await stat(cwd)).isDirectory()) throw new Error('La cartella di VS Code non è disponibile.');
  const executable = await findClaude();
  const launch = 'Apri Claude Code';
  if (await vscode.window.showInformationMessage('Aprire Claude Code con il tuo abbonamento?', {
    modal: true, detail: [model?.label, hostname(), cwd].filter(Boolean).join(' · '),
  }, launch) !== launch) return false;

  const env = { ...process.env };
  for (const key of Object.keys(env)) if (billingOverrides.includes(key.toUpperCase())) delete env[key];
  let subscription = false;
  try {
    const { stdout } = await exec(executable, ['auth', 'status', '--json'], { cwd, env, timeout: 8000, maxBuffer: 64 * 1024 });
    const status = JSON.parse(stdout);
    subscription = status.loggedIn === true && status.authMethod === 'claude.ai' && status.apiProvider === 'firstParty';
  } catch { /* Claude Code returns a nonzero exit status for a missing login. */ }
  if (!subscription) throw new Error('Accedi con il tuo abbonamento nel terminale di questa macchina usando claude auth login, poi riprova.');

  const terminal = vscode.window.createTerminal({
    name: 'Claude Code · Abbonamento', cwd: folder.uri,
    shellPath: process.execPath, shellArgs: ['-e', runInTerminal, '--', executable, model?.id ?? '', ...billingOverrides],
    strictEnv: true, isTransient: true,
    env: { ...env, ELECTRON_RUN_AS_NODE: '1', TERM: 'xterm-256color', COLORTERM: 'truecolor' },
  });
  terminal.show();
  return true;
}
