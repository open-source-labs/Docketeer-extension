import { spawn, type ChildProcess } from 'node:child_process';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isRecord } from '../../contracts/record';
import { CommandError } from '../operation';

export function configDir() { return process.env.DOCKER_CONFIG || join(homedir(), '.docker'); }

export function dockerConfig(signal: AbortSignal) { return readConfig(join(configDir(), 'config.json'), signal); }

export async function readConfig(path: string, signal: AbortSignal): Promise<Record<string, unknown>> {
  const configError = () => new CommandError(503, 'Docker client configuration could not be verified. Restore a valid guest Docker configuration before retrying.');
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw configError();
  });
  if (!file) return {};
  try {
    const max = 1024 * 1024;
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > max) throw configError();
    const buffer = Buffer.alloc(stat.size + 1);
    let size = 0;
    while (size < buffer.length) {
      signal.throwIfAborted();
      const read = await file.read(buffer, size, buffer.length - size);
      if (!read.bytesRead) break;
      size += read.bytesRead;
    }
    if (size !== stat.size) throw configError();
    if (!size) throw configError();
    const config: unknown = JSON.parse(buffer.toString('utf8', 0, size));
    if (!isRecord(config)) throw configError();
    return config;
  } catch { throw configError(); }
  finally { await file.close(); }
}

// The CLI injects these daemon-specific defaults into newly launched containers.
export function containerProxyEnv(config: Record<string, unknown>, host: string): string[] {
  if (config.proxies == null) return [];
  const invalid = () => new CommandError(503, 'Invalid Docker proxy configuration');
  if (!isRecord(config.proxies)) throw invalid();
  const settings = config.proxies[host] ?? config.proxies.default;
  if (settings == null) return [];
  if (!isRecord(settings)) throw invalid();
  const env: string[] = [];
  for (const prefix of ['http', 'https', 'no', 'ftp', 'all']) {
    const value = settings[prefix + 'Proxy'];
    if (value == null || value === '') continue;
    if (typeof value !== 'string') throw invalid();
    const key = prefix + '_proxy';
    env.push(key.toUpperCase() + '=' + value, key + '=' + value);
  }
  return env;
}

function killProcessGroup(child: ChildProcess) {
  if (!child.pid) return;
  if (process.platform === 'win32') child.kill('SIGKILL');
  else {
    try { process.kill(-child.pid, 'SIGKILL'); }
    catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ESRCH') child.kill('SIGKILL'); }
  }
}

// This is Docker's existing optional helper protocol. Only the operator's local
// configuration selects a helper. No helper executable or new store is installed.
async function helperAuth(name: unknown, server: string, signal: AbortSignal): Promise<Record<string, string>> {
  if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(name)) throw new CommandError(503, 'Invalid Docker credential helper');
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn('docker-credential-' + name, ['get'], { shell: false,
      detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'ignore'] });
    let length = 0, failed = false;
    const output: Buffer[] = [];
    const stop = () => { failed = true; killProcessGroup(child); };
    signal.addEventListener('abort', stop, { once: true });
    const timer = setTimeout(stop, 10_000);
    child.stdin.on('error', stop);
    child.stdout.on('error', stop);
    child.stdout.on('data', (chunk: Buffer) => {
      length += chunk.length;
      if (length > 65536) stop();
      else output.push(chunk);
    });
    child.once('error', () => { failed = true; });
    child.once('close', code => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      const answer = Buffer.concat(output).toString().trim();
      if (!failed && code !== 0 && answer === 'credentials not found in native keychain') return resolve({});
      try {
        const record: unknown = JSON.parse(answer);
        if (failed || code !== 0 || !isRecord(record) || typeof record.Username !== 'string' || typeof record.Secret !== 'string') {
          throw new Error();
        }
        resolve(record.Username === '<token>' ? { identitytoken: record.Secret } : { username: record.Username, password: record.Secret });
      } catch { reject(new CommandError(503, 'Docker registry credential unavailable')); }
    });
    child.stdin.end(server);
  });
}

export async function pullAuth(config: Record<string, unknown>, reference: string, signal: AbortSignal) {
  const first = reference.split('/')[0] ?? '';
  const registry = reference.includes('/') && (first.includes('.') || first.includes(':') || first === 'localhost' || /[A-Z]/.test(first))
    ? first.toLowerCase() : 'docker.io';
  const hub = registry === 'docker.io' || registry === 'index.docker.io';
  const server = hub ? 'https://index.docker.io/v1/' : registry;
  const helpers = config.credHelpers;
  if (helpers != null && !isRecord(helpers)) throw new CommandError(503, 'Invalid Docker registry configuration');
  const helper = (isRecord(helpers) && (helpers[server] || helpers[registry])) || config.credsStore;
  if (helper) {
    const credential = await helperAuth(helper, server, signal);
    return Buffer.from(JSON.stringify({ serveraddress: server, ...credential })).toString('base64url');
  }
  const auths = config.auths;
  if (auths == null) return Buffer.from('{}').toString('base64url');
  if (!isRecord(auths)) throw new CommandError(503, 'Invalid Docker registry configuration');
  const auth = auths[server] ?? auths[registry] ?? auths['https://' + registry] ?? auths['http://' + registry];
  const result: Record<string, string> = { serveraddress: server };
  if (auth !== undefined) {
    if (!isRecord(auth)) throw new CommandError(503, 'Invalid Docker registry credential');
    if (typeof auth.auth === 'string' && auth.auth) {
      const pair = Buffer.from(auth.auth, 'base64').toString();
      const sep = pair.indexOf(':');
      if (sep < 1) throw new CommandError(503, 'Invalid Docker registry credential');
      result.username = pair.slice(0, sep);
      result.password = pair.slice(sep + 1).replace(/\0+$/, '');
    }
    for (const key of ['identitytoken', 'registrytoken']) {
      if (typeof auth[key] === 'string') result[key] = auth[key];
    }
  }
  return Buffer.from(JSON.stringify(result)).toString('base64url');
}
