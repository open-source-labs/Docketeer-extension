jest.unmock('node:fs/promises');
const http = require('node:http');
const { EventEmitter, once } = require('node:events');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const fs = jest.requireActual('node:fs/promises');
// Redirect the transport only inside Jest. Runtime target validation still uses the fixed guest socket.
jest.mock('../../../backend/controllers/docker/packagedTarget', () => ({
  ...jest.requireActual('../../../backend/controllers/docker/packagedTarget'),
  get socketPath() { return join(dir, 's'); },
}));
const { inspect, engineRequest } = jest.requireActual('../../../backend/controllers/docker/engine');


let server, handle, dir, previous, context, previousConfig;
const version = { ApiVersion: '1.56', MinAPIVersion: '1.44' };
let calls;
beforeEach(async () => {
  previousConfig = process.env.DOCKER_CONFIG;
  previous = process.env.DOCKER_HOST;
  context = process.env.DOCKER_CONTEXT;
  delete process.env.DOCKER_CONTEXT;
  dir = await fs.mkdtemp(join(tmpdir(), 'dk-'));
  const path = join(dir, 's');
  process.env.DOCKER_CONFIG = dir;
  delete process.env.DOCKER_HOST;
  calls = [];
  server = http.createServer((req, res) => {
    calls.push([req.method, req.url]);
    handle(req, res);
  });
  server.listen(path);
  await once(server, 'listening');
});
afterEach(async () => {
  if (previousConfig === undefined) delete process.env.DOCKER_CONFIG;
  else process.env.DOCKER_CONFIG = previousConfig;
  if (previous === undefined) delete process.env.DOCKER_HOST;
  else process.env.DOCKER_HOST = previous;
  if (context === undefined) delete process.env.DOCKER_CONTEXT;
  else process.env.DOCKER_CONTEXT = context;
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await fs.rm(dir, { recursive: true });
});

test('negotiates within the tested range, encodes registry names, and accepts an already-stopped reply', async () => {
  handle = (req, res) => {
    if (req.method === 'POST') return res.writeHead(304).end();
    res.end(JSON.stringify(req.url === '/version' ? version : { Id: 'sha256:test' }));
  };
  await expect(inspect(new EventEmitter(), 'image', 'acme/web:v1')).resolves.toEqual({ Id: 'sha256:test' });
  await engineRequest(new EventEmitter(), 'POST', '/containers/worker/stop', [204, 304]);
  expect(calls).toEqual([['GET', '/version'], ['GET', '/v1.51/images/acme%2Fweb%3Av1/json'], ['POST', '/v1.51/containers/worker/stop']]);
});

test.each([
  [{ ApiVersion: '1.40', MinAPIVersion: '1.25' }],
  [{ ApiVersion: '1.59', MinAPIVersion: '1.52' }],
  [{ ApiVersion: '1.51', MinAPIVersion: null }],
])('refuses an incompatible handshake before dispatch', async release => {
  handle = (_req, res) => res.end(JSON.stringify(release));
  await expect(engineRequest(new EventEmitter(), 'DELETE', '/containers/foo', [204])).rejects.toMatchObject({ status: 503 });
  expect(calls).toEqual([['GET', '/version']]);
});

test.each([[404, 'private body', 404], [401, 'private body', 500], [200, '[]', 502], [200, 'oops', 502]])(
  'redacts a failed or malformed inspect response', async (status, body, expected) => {
    handle = (req, res) => req.url === '/version' ? res.end(JSON.stringify(version)) : res.writeHead(status).end(body);
    const result = inspect(new EventEmitter(), 'container', '/sample');
    await expect(result).rejects.toMatchObject({ status: expected });
    await expect(result).rejects.not.toThrow(body);
    expect(calls.at(-1)).toEqual(['GET', '/v1.51/containers/sample/json']);
  });

test('a configured API pin still requires a valid advertised maximum', async () => {
  const prior = process.env.DOCKER_API_VERSION;
  process.env.DOCKER_API_VERSION = '1.51';
  try {
    handle = (_req, res) => res.end(JSON.stringify({ MinAPIVersion: '1.41' }));
    await expect(engineRequest(new EventEmitter(), 'POST', '/containers/fixture/start', [204])).rejects.toMatchObject({ status: 503 });
    expect(calls).toEqual([['GET', '/version']]);
  } finally {
    if (prior === undefined) delete process.env.DOCKER_API_VERSION;
    else process.env.DOCKER_API_VERSION = prior;
  }
});

test('rejects a truncated mutation acknowledgement without replaying it', async () => {
  handle = (req, res) => req.url === '/version' ? res.end(JSON.stringify(version)) : res.destroy();
  await expect(engineRequest(new EventEmitter(), 'DELETE', '/containers/foo', [204])).rejects.toThrow('Check resource state');
  expect(calls).toHaveLength(2);
});

test('client disconnect closes an in-flight Engine response', async () => {
  const owner = new EventEmitter();
  const started = Promise.withResolvers();
  const closed = Promise.withResolvers();
  handle = (req, res) => {
    if (req.url === '/version') return res.end(JSON.stringify(version));
    res.once('close', closed.resolve);
    res.write('{"Id":');
    started.resolve();
  };
  const result = inspect(owner, 'container', 'sample');
  await started.promise;
  owner.emit('close');
  await expect(result).rejects.toMatchObject({ status: 499 });
  await closed.promise;
  expect(owner.listenerCount('close')).toBe(0);
});

test('raw TTY and multiplexed non-TTY output retain unicode across frame boundaries', () => {
  const { decodeLogs } = jest.requireActual('../../../backend/controllers/docker/logStream');
  function frame(type, data) {
    const header = Buffer.alloc(8);
    header[0] = type;
    header.writeUInt32BE(data.length, 4);
    return Buffer.concat([header, data]);
  }
  const bytes = Buffer.from('é');
  expect(decodeLogs(bytes, true)).toEqual({ stdout: 'é', stderr: '' });
  const stream = Buffer.concat([frame(1, bytes.subarray(0, 1)), frame(2, Buffer.from('err')), frame(1, bytes.subarray(1))]);
  expect(decodeLogs(stream, false)).toEqual({ stdout: 'é', stderr: 'err' });
  for (const broken of [stream.subarray(0, 3), stream.subarray(0, -1), frame(3, Buffer.from('private'))]) {
    expect(() => decodeLogs(broken, false)).toThrow('Invalid Docker log stream');
  }
});

test('an explicit host context never falls through to the local daemon', async () => {
  process.env.DOCKER_CONTEXT = 'fixture-context';
  await expect(inspect(new EventEmitter(), 'container', 'worker')).rejects.toMatchObject({ status: 409 });
  await expect(engineRequest(new EventEmitter(), 'DELETE', '/containers/worker', [204])).rejects.toMatchObject({ status: 409 });
  expect(calls).toEqual([]);
});

test('missing-image pull sends only the selected registry credential and rejects an error inside HTTP 200', async () => {
  const { runImage } = jest.requireActual('../../../backend/controllers/docker/runImage');
  const auth = Buffer.from('fixture:test-only').toString('base64');
  await fs.writeFile(join(dir, 'config.json'), JSON.stringify({ auths: {
    'private.invalid': { auth }, 'other.invalid': { identitytoken: 'not-for-this-registry' },
  } }));
  let received;
  handle = (req, res) => {
    if (req.url === '/version') return res.end(JSON.stringify(version));
    if (req.url.startsWith('/v1.51/images/create?')) {
      received = JSON.parse(Buffer.from(req.headers['x-registry-auth'], 'base64url').toString());
      return res.end('{"status":"partway"}\n{"errorDetail":{"message":"registry details"}}\n');
    }
    res.writeHead(404).end();
  };
  await expect(runImage(new EventEmitter(), 'fixture', 'private.invalid/team/fixture:tag')).rejects.toThrow('Docker image pull failed');
  expect(received).toEqual({ serveraddress: 'private.invalid', username: 'fixture', password: 'test-only' });
  expect(calls.map(([method, path]) => [method, path.split('?')[0]])).toEqual([
    ['GET', '/version'], ['POST', '/v1.51/containers/create'], ['GET', '/v1.51/images/private.invalid%2Fteam%2Ffixture%3Atag/json'],
    ['POST', '/v1.51/images/create'],
  ]);
});

test('a container name conflict cannot pull, overwrite the container or replay create', async () => {
  const { runImage } = jest.requireActual('../../../backend/controllers/docker/runImage');
  handle = (req, res) => req.url === '/version' ? res.end(JSON.stringify(version)) : res.writeHead(409).end();
  await expect(runImage(new EventEmitter(), 'taken', 'fixture:tag')).rejects.toMatchObject({ status: 500 });
  expect(calls).toEqual([['GET', '/version'], ['POST', '/v1.51/containers/create?name=taken']]);
});

test('registry helper receives one selected server over stdin and produces a scoped token', async () => {
  const { PassThrough } = require('node:stream');
  const { spawn } = require('node:child_process');
  const { pullAuth } = require('../../../backend/controllers/docker/clientConfig');
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() });
  spawn.mockReturnValueOnce(child);
  const lookup = pullAuth({ credHelpers: { 'one.invalid': 'fixture' } }, 'one.invalid/team/img', new AbortController().signal);
  expect(spawn).toHaveBeenCalledWith('docker-credential-fixture', ['get'], expect.objectContaining({ shell: false }));
  expect(child.stdin.read().toString()).toBe('one.invalid');
  child.stdout.write(JSON.stringify({ Username: '<token>', Secret: 'fixture-only' }));
  child.emit('close', 0);
  expect(JSON.parse(Buffer.from(await lookup, 'base64url').toString())).toEqual({ serveraddress: 'one.invalid', identitytoken: 'fixture-only' });
  await expect(pullAuth({ credsStore: '../invalid' }, 'fixture:v1', new AbortController().signal)).rejects.toMatchObject({ status: 503 });
  expect(spawn).toHaveBeenCalledTimes(1);
});

test('missing immutable image IDs never initiate registry discovery', async () => {
  const { runImage } = jest.requireActual('../../../backend/controllers/docker/runImage');
  handle = (req, res) => req.url === '/version' ? res.end(JSON.stringify(version)) : res.writeHead(404).end();
  await expect(runImage(new EventEmitter(), 'fixture', 'sha256:' + 'a'.repeat(64))).rejects.toMatchObject({ status: 404 });
  expect(calls).toHaveLength(2);
});

test('run selects proxy defaults for the specific daemon and limits them to Docker proxy keys', () => {
  const { containerProxyEnv } = require('../../../backend/controllers/docker/clientConfig');
  const config = { proxies: { default: { noProxy: 'localhost' }, daemon: { httpsProxy: 'https://proxy.invalid', unknown: 'ignored' } } };
  expect(containerProxyEnv(config, 'daemon')).toEqual(['HTTPS_PROXY=https://proxy.invalid', 'https_proxy=https://proxy.invalid']);
  expect(containerProxyEnv(config, 'other')).toEqual(['NO_PROXY=localhost', 'no_proxy=localhost']);
  expect(() => containerProxyEnv({ proxies: { default: { httpProxy: 42 } } }, 'other')).toThrow('Invalid Docker proxy');
});

test('stored remote selection prevents any socket request; explicit local selection applies configured headers', async () => {
  await fs.writeFile(join(dir, 'config.json'), JSON.stringify({
    currentContext: 'elsewhere', HttpHeaders: { 'X-Fixture-Identity': 'limited' },
  }));
  await expect(engineRequest(new EventEmitter(), 'DELETE', '/containers/fixture', [204])).rejects.toMatchObject({ status: 409 });
  expect(calls).toEqual([]);
  process.env.DOCKER_HOST = 'unix:///var/run/docker.sock';
  let received;
  handle = (req, res) => {
    received = req.headers['x-fixture-identity'];
    res.end(JSON.stringify(req.url === '/version' ? version : { Id: 'fixture' }));
  };
  await expect(inspect(new EventEmitter(), 'container', 'fixture')).resolves.toEqual({ Id: 'fixture' });
  expect(received).toBe('limited');
});

test('packaged local header and API settings reject unsafe values before any dial', async () => {
  const { packagedTarget } = jest.requireActual('../../../backend/controllers/docker/packagedTarget');
  process.env.DOCKER_HOST = 'unix:///var/run/docker.sock';
  const previousHeaders = process.env.DOCKER_CUSTOM_HEADERS;
  const previousPin = process.env.DOCKER_API_VERSION;
  const signal = new AbortController().signal;
  try {
    process.env.DOCKER_API_VERSION = '1.50';
    process.env.DOCKER_CUSTOM_HEADERS = '"X-Fixture=a,b",X-Other=c';
    expect(await packagedTarget(signal)).toEqual({ headers: { 'x-fixture': 'a,b', 'x-other': 'c' }, pin: 50 });
    for (const headers of ['Transfer-Encoding=chunked', 'Content-Length=1', 'Host=remote', 'invalid', 'X-Bad=x\ny']) {
      process.env.DOCKER_CUSTOM_HEADERS = headers;
      await expect(packagedTarget(signal)).rejects.toMatchObject({ status: 503 });
    }
    delete process.env.DOCKER_CUSTOM_HEADERS;
    process.env.DOCKER_API_VERSION = 'malformed';
    await expect(packagedTarget(signal)).rejects.toMatchObject({ status: 503 });
  } finally {
    if (previousHeaders === undefined) delete process.env.DOCKER_CUSTOM_HEADERS;
    else process.env.DOCKER_CUSTOM_HEADERS = previousHeaders;
    if (previousPin === undefined) delete process.env.DOCKER_API_VERSION;
    else process.env.DOCKER_API_VERSION = previousPin;
  }
});

test.each([204, 500])('detached run reports the start response (%i) without waiting for exit', async status => {
  const { runImage } = jest.requireActual('../../../backend/controllers/docker/runImage');
  const id = 'a'.repeat(64);
  handle = (req, res) => {
    if (req.url === '/version') return res.end(JSON.stringify(version));
    if (req.url.includes('/create?')) return res.writeHead(201).end(JSON.stringify({ Id: id }));
    res.writeHead(status).end();
  };
  const start = runImage(new EventEmitter(), 'worker', 'fixture:latest', true);
  if (status === 204) await expect(start).resolves.toBeUndefined();
  else await expect(start).rejects.toThrow();
  expect(calls.map(([, path]) => path)).toEqual(['/version', '/v1.51/containers/create?name=worker', '/v1.51/containers/' + id + '/start']);
});
