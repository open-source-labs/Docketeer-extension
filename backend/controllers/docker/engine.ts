import { Agent, request, type IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { isRecord } from '../../contracts/record';
import { packagedTarget, socketPath } from './packagedTarget';
import { CommandError, runOperation, type CommandLifetime, type Operation } from '../operation';

const agent = new Agent({ keepAlive: true, maxTotalSockets: 8, maxFreeSockets: 2, timeout: 30_000 });

export class EngineStatusError extends CommandError {
  constructor(readonly engineStatus: number) {
    super(engineStatus === 404 ? 404 : 500, engineStatus === 404 ? 'Resource not found' : 'internal server error');
  }
}

// Only a backend-created job can receive input. The HTTP upgrade provides a
// duplex stream so the archive never has to be staged on an application volume.
function attachJob(socketPath:string, prefix:string, id:string, headers:Record<string,string>, signal:AbortSignal) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new CommandError(400,'Invalid scan job identity');
  return new Promise<Duplex>((resolve,reject)=>{
    const req=request({socketPath,method:'POST',agent:false,signal,maxHeaderSize:16384,
      path:prefix+'/containers/'+id+'/attach?stream=1&stdin=1&stdout=1&stderr=1',
      headers:{...headers,Connection:'Upgrade',Upgrade:'tcp'}});
    req.once('response',res=>{res.destroy();reject(new CommandError(502,'Scan job attachment refused'));});
    req.once('error',()=>reject(new CommandError(502,'Scan job attachment interrupted')));
    req.once('upgrade',(res,socket,head)=>{
      if (res.statusCode!==101 || res.headers.upgrade?.toLowerCase()!=='tcp' || signal.aborted) {
        socket.destroy(); reject(new CommandError(502,'Scan job attachment unavailable'));return;
      }
      const abort=()=>socket.destroy();
      signal.addEventListener('abort',abort,{once:true});
      socket.once('close',()=>signal.removeEventListener('abort',abort));
      if (head.length) socket.unshift(head);
      resolve(socket);
    });
    req.end();
  });
}

type Verb = 'GET' | 'POST' | 'DELETE';
type Body = Record<string, unknown>;
type Open = (method: Verb, path: string, success: readonly number[], body?: Body, registryAuth?: string) => Promise<IncomingMessage>;

function interrupted(method: string) {
  return new CommandError(502, method === 'GET' ? 'Docker Engine response interrupted' :
    'Docker Engine acknowledgement interrupted. Check resource state before retrying.');
}

function open(socketPath: string, prefix: string, work: Operation, defaults: Record<string, string>, exclusive = false): Open {
  return (method, path, success, body, registryAuth) => new Promise((resolve, reject) => {
    const headers = { ...defaults };
    if (body) headers['Content-Type'] = 'application/json';
    if (registryAuth) headers['X-Registry-Auth'] = registryAuth;
    const req = request({ socketPath, path: prefix + path, method, agent: exclusive ? false : agent,
      signal: work.signal, headers, maxHeaderSize: 16_384 }, res => {
      if (!success.includes(res.statusCode ?? 0)) {
        res.destroy();
        reject(new EngineStatusError(res.statusCode ?? 0));
      } else resolve(res);
    });
    req.once('error', (error: NodeJS.ErrnoException) => {
      if (['ENOENT', 'ECONNREFUSED', 'EACCES'].includes(error.code ?? '')) {
        reject(new CommandError(503, 'Local Desktop Engine unavailable. Check Docker Desktop and its mounted /var/run/docker.sock.'));
      } else reject(interrupted(method));
    });
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

async function read(res: IncomingMessage, work: Operation, method: Verb) {
  const chunks: Buffer[] = [];
  try {
    for await (const part of res) {
      const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part);
      work.account(chunk.length);
      work.signal.throwIfAborted();
      chunks.push(chunk);
    }
    if (!res.complete) throw interrupted(method);
    return Buffer.concat(chunks);
  } catch { throw interrupted(method); }
}

export function engineJson(bytes: Buffer): unknown {
  try { return JSON.parse(bytes.toString()); }
  catch { throw new CommandError(502, 'Invalid Docker Engine response'); }
}

function minor(value: unknown) {
  return typeof value === 'string' && /^1\.\d{1,3}$/.test(value) ? Number(value.slice(2)) : NaN;
}

let negotiated: { path: string; minimum: number; maximum: number; until: number } | undefined;
async function version(socketPath: string, work: Operation, ceiling: number, headers: Record<string, string>, pin?: number) {
  if (negotiated?.path !== socketPath || negotiated.until <= performance.now()) {
    const result = engineJson(await read(await open(socketPath, '', work, headers)('GET', '/version', [200]), work, 'GET'));
    const maximum = isRecord(result) ? minor(result.ApiVersion) : NaN;
    const minimum = isRecord(result) ? minor(result.MinAPIVersion) : NaN;
    if (!(minimum <= maximum)) throw new CommandError(503, 'Invalid Docker Engine API range');
    negotiated = { path: socketPath, minimum, maximum, until: performance.now() + 30_000 };
  }
  const selected = pin ?? Math.min(ceiling, negotiated.maximum);
  if (selected > Math.min(ceiling, negotiated.maximum)) throw new CommandError(503, 'Unsupported DOCKER_API_VERSION. Unset it to negotiate with the local Engine.');
  if (!(selected >= Math.max(negotiated.minimum, 41))) throw new CommandError(503, 'Incompatible Docker Engine API');
  return '/v1.' + selected;
}

// Only backend handlers construct paths. No HTTP route accepts an Engine method or URL.
interface EngineSession {
  signal: AbortSignal;
  request: (method: Verb, path: string, success: readonly number[], body?: Body, registryAuth?: string) => Promise<Buffer>;
  // Foreground attach/wait must receive headers before start. Give each one a
  // separate socket so eight simultaneous foreground jobs cannot deadlock the pool.
  stream: Open;
  attachJob: (id:string)=>Promise<Duplex>;
  read: (response: IncomingMessage, method: Verb) => Promise<Buffer>;
}

export async function engineSession<T>(owner: CommandLifetime, timeout: number, ceiling: 51 | 56,
  action: (session: EngineSession) => Promise<T>, admission: false | 'cleanup' = false): Promise<T> {
  return runOperation<T>(owner, timeout, admission, (work, finish) => {
    const local = new AbortController();
    const lifetime = { ...work, signal: AbortSignal.any([work.signal, local.signal]) };
    async function execute() {
      const target = await packagedTarget(lifetime.signal);
      const prefix = await version(socketPath, lifetime, ceiling, target.headers, target.pin);
      const pooled = open(socketPath, prefix, lifetime, target.headers);
      try {
        return await action({
          signal: lifetime.signal,
          attachJob: id=>attachJob(socketPath,prefix,id,target.headers,lifetime.signal),
          request: async (method, path, accepted, body, auth) => read(await pooled(method, path, accepted, body, auth), lifetime, method),
          stream: open(socketPath, prefix, lifetime, target.headers, true),
          read: (res, method) => read(res, lifetime, method),
        });
      } finally { local.abort(); }
    }
    void execute().then(value => finish(null, value), (error: unknown) => {
      negotiated = undefined;
      finish(error instanceof CommandError ? error : new CommandError(502, 'Docker Engine request failed'));
    });
  });
}

export async function engineRequest(owner: CommandLifetime, method: Verb, path: string,
  success: readonly number[], body?: Body, ceiling: 51 | 56 = 51): Promise<Buffer> {
  return engineSession(owner, 120_000, ceiling, session => session.request(method, path, success, body));
}

export async function inspect(owner: CommandLifetime, kind: 'container' | 'image', id: string) {
  const selector = kind === 'container' ? id.replace(/^\//, '') : id;
  const result = engineJson(await engineRequest(owner, 'GET', '/' + kind + 's/' + encodeURIComponent(selector) + '/json', [200]));
  if (!isRecord(result) || typeof result.Id !== 'string' || !result.Id) throw new CommandError(502, 'Invalid inspection result');
  return result;
}
