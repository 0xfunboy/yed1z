import { access, lstat, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { connect, createServer, type Socket, type Server } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import type { AdapterConnection } from './types.ts';

// Private network namespace. Each socket reaches one fixed provider service.
// TLS, account sign-in and model selection remain owned by the official CLI.
const endpoints = ['daily-cloudcode-pa.googleapis.com', 'cloudcode-pa.googleapis.com', 'oauth2.googleapis.com', 'jetski-webchannel.googleapis.com'];
const inside = '/home/agent';
const dataDir = inside + '/.gemini/antigravity-cli';
const relay = `
const net = process.getBuiltinModule('net');
const { spawn } = process.getBuiltinModule('child_process');
const hosts = process.argv[1].split(',');
const proxy = process.getBuiltinModule('http').createServer((_, res) => { res.writeHead(403); res.end(); });
proxy.on('connect', (req, client, head) => {
  const index = hosts.findIndex(host => req.url === host + ':443');
  if (index < 0) return client.destroy();
  const peer = net.connect('/channels/' + index);
  client.on('error', () => peer.destroy()); peer.on('error', () => client.destroy());
  client.on('close', () => peer.destroy()); peer.on('close', () => client.destroy());
  peer.once('connect', () => {
    client.write('HTTP/1.1 200 Connection established\\r\\n\\r\\n');
    if (head.length) peer.write(head);
    client.pipe(peer).pipe(client);
  });
});
proxy.listen(18189, '127.0.0.1', () => {
  const child = spawn('/runtime/agy', process.argv.slice(2), {stdio: 'inherit'});
  child.on('exit', code => process.exit(code ?? 1)); child.on('error', () => process.exit(1));
});
`;

async function executable(command: string): Promise<string> {
  if (path.basename(command) !== 'agy') throw new Error('Il profilo testuale richiede la CLI ufficiale agy.');
  for (const file of (path.isAbsolute(command) ? [command] : (process.env.PATH ?? '').split(path.delimiter).filter(path.isAbsolute).map(dir => path.join(dir, command)))) {
    try { await access(file, constants.X_OK); return await realpath(file); } catch { /* Try next installed executable. */ }
  }
  throw new Error('CLI Antigravity non disponibile sul coordinator.');
}

export async function withAntigravityText<T>(connection: AdapterConnection, signal: AbortSignal, run: (launch: { command: string; args: string[]; cwd: string }) => Promise<T>): Promise<T> {
  if (process.platform !== 'linux') throw new Error('Il profilo testuale Antigravity richiede il sandbox Linux.');
  signal.throwIfAborted();
  const binary = await executable(connection.command ?? 'agy');
  const account = connection.isolatedProfilePath;
  const profile = account ? path.join(account, 'gemini') : path.join(homedir(), '.gemini');
  const token = path.join(profile, 'antigravity-cli/antigravity-oauth-token');
  const info = await lstat(token);
  if (!info.isFile() || await realpath(token) !== token || info.uid !== process.getuid?.() || (info.mode & 0o077))
    throw new Error('Credenziale del profilo Antigravity assente o non privata.');
  const temp = await mkdtemp(path.join(tmpdir(), 'yed1z-text-'));
  const channels = path.join(temp, 'channels'), cwd = path.join(temp, 'workspace');
  const servers: Server[] = [], sockets = new Set<Socket>();
  const track = (socket: Socket) => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); return socket; };
  try {
    await mkdir(channels); await mkdir(cwd);
    for (const [i, host] of endpoints.entries()) {
      const server = createServer(client => {
        track(client);
        const remote = track(connect(443, host));
        client.on('error', () => remote.destroy()); remote.on('error', () => client.destroy());
        client.once('close', () => remote.destroy()); remote.once('close', () => client.destroy());
        client.pipe(remote).pipe(client);
      });
      server.maxConnections = 32;
      servers.push(server);
      await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(path.join(channels, String(i)), resolve); });
    }
    const args = ['--die-with-parent', '--unshare-all', '--new-session', '--clearenv',
      '--setenv', 'HTTPS_PROXY', 'http://127.0.0.1:18189', '--setenv', 'LANG', 'C.UTF-8', '--setenv', 'HOME', inside, '--setenv', 'PATH', '/runtime', '--setenv', 'XDG_CONFIG_HOME', inside + '/.config',
      '--ro-bind', '/usr/lib', '/usr/lib', '--ro-bind', '/usr/lib64', '/usr/lib64', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
      '--ro-bind', '/etc/ssl/certs/ca-certificates.crt', '/etc/ssl/certs/ca-certificates.crt',
      '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--tmpfs', '/home', '--dir', dataDir, '--dir', inside + '/.config',
      '--ro-bind', token, dataDir + '/antigravity-oauth-token',
      '--ro-bind', channels, '/channels', '--ro-bind', process.execPath, '/runtime/node', '--ro-bind', binary, '/runtime/agy',
      '--ro-bind', cwd, cwd, '--chdir', cwd, '--', '/runtime/node', '-e', relay, endpoints.join(','),
      'acp', '--sandbox', '--disable-telemetry', '--include-default-customizations=false', '--gemini-dir', inside + '/.gemini', '--app-data-dir', 'antigravity-cli'];
    signal.throwIfAborted();
    return await run({ command: '/usr/bin/bwrap', args, cwd });
  } finally {
    for (const server of servers) server.close();
    for (const socket of sockets) socket.destroy();
    await rm(temp, { recursive: true, force: true });
  }
}
