import { createHash } from 'node:crypto';
import { validateHeaderName, validateHeaderValue } from 'node:http';
import { join } from 'node:path';
import { localEngineGuidance } from '../../contracts/engineTarget';
import { isRecord } from '../../contracts/record';
import { CommandError } from '../operation';
import { configDir, dockerConfig, readConfig } from './clientConfig';

export const socketPath = '/var/run/docker.sock';
const socketHost = 'unix://' + socketPath;
const selection = () => new CommandError(409, localEngineGuidance);
const invalidHeaders = () => new CommandError(503, 'Invalid local Engine headers. Check Docker HttpHeaders and DOCKER_CUSTOM_HEADERS.');

// Match Go's case-insensitive field lookup, rejecting ambiguous duplicate spellings.
function field(config: Record<string, unknown>, name: string) {
  const keys = Object.keys(config).filter(k => k.toLowerCase() === name);
  if (keys.length > 1) throw selection();
  return keys[0] === undefined ? undefined : config[keys[0]];
}

function localHeaders(config: Record<string, unknown>) {
  const configured = field(config, 'httpheaders') ?? {};
  if (!isRecord(configured)) throw invalidHeaders();
  let entries = Object.entries(configured);
  const csv = process.env.DOCKER_CUSTOM_HEADERS;
  if (csv) {
    entries = [];
    const fields = /(?:"((?:[^"]|"")*)"|([^",]+))(,|$)/gy;
    while (fields.lastIndex < csv.length) {
      const match = fields.exec(csv);
      if (!match) throw invalidHeaders();
      const pair = (match[1]?.replace(/""/g, '"') ?? match[2] ?? '');
      const separator = pair.indexOf('=');
      if (separator < 1 || (match[3] && fields.lastIndex === csv.length)) throw invalidHeaders();
      entries.push([pair.slice(0, separator).trim(), pair.slice(separator + 1)]);
    }
  }
  const result: Record<string, string> = Object.create(null);
  let bytes = 0;
  for (const [name, value] of entries) {
    const key = name.toLowerCase();
    if (typeof value !== 'string' || /^(host|connection|upgrade|transfer-encoding|content-length|content-type|expect|te|trailer|x-registry-auth|x-registry-config)$/.test(key)) throw invalidHeaders();
    try { validateHeaderName(name); validateHeaderValue(name, value); } catch { throw invalidHeaders(); }
    bytes += Buffer.byteLength(name) + Buffer.byteLength(value) + 4;
    if (bytes > 16384) throw invalidHeaders();
    result[key] = value;
  }
  return result;
}

export async function packagedTarget(signal: AbortSignal) {
  const { DOCKER_HOST: host, DOCKER_CONTEXT: explicit } = process.env;
  if ((host && explicit) || (host && host !== socketHost) || process.env.DOCKER_TLS ||
      process.env.DOCKER_TLS_VERIFY || process.env.DOCKER_CERT_PATH) throw selection();
  const config = await dockerConfig(signal);
  // An explicit local selection supersedes unrelated saved CLI state.
  const context = explicit || (host ? 'default' : field(config, 'currentcontext'));
  if (context !== undefined && context !== '' && context !== 'default') {
    if (typeof context !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.+-]{0,254}$/.test(context)) throw selection();
    const digest = createHash('sha256').update(context).digest('hex');
    const meta = await readConfig(join(configDir(), 'contexts', 'meta', digest, 'meta.json'), signal);
    const endpoint = isRecord(meta.Endpoints) ? meta.Endpoints.docker : undefined;
    if (meta.Name !== context || !isRecord(endpoint) || endpoint.Host !== socketHost || (endpoint.SkipTLSVerify !== undefined && endpoint.SkipTLSVerify !== false)) throw selection();
  }
  const pin = process.env.DOCKER_API_VERSION;
  if (pin && !/^1\.\d{2}$/.test(pin)) throw new CommandError(503, 'Invalid DOCKER_API_VERSION. Unset it to negotiate with the local Engine.');
  return { headers: localHeaders(config), pin: pin ? Number(pin.slice(2)) : undefined };
}
