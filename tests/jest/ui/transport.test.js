import { createDockerDesktopClient } from '@docker/extension-api-client';
import { randomBytes } from 'node:crypto';
import { authorizeBrowser } from '../../../ui/src/models/browserSession';
import { ddClientRequest } from '../../../ui/src/models/ddClientRequest';
import { NetworkService } from '../../../ui/src/models/docker/NetworkService';
import { VolumeService } from '../../../ui/src/models/docker/VolumeService';
import { ContainerService } from '../../../ui/src/models/docker/ContainerService';
import { ImageService } from '../../../ui/src/models/docker/ImageService';
import { osvConfig, osvSource, osvVersion } from '../../../backend/contracts/osv';

async function unlock() {
  const token = randomBytes(32).toString('hex');
  fetch.mockResolvedValueOnce({ status: 204 });
  await expect(authorizeBrowser(token)).resolves.toBe(true);
  fetch.mockClear();
  return token;
}

test('network attachment uses the Desktop service and forwards the two identities', async () => {
  const request = jest.fn().mockResolvedValue(undefined);
  createDockerDesktopClient.mockReturnValue({ extension: { vm: { service: { request } } } });
  await expect(NetworkService.connectContainerToNetwork('bridge', 'api')).resolves.toBe(true);
  expect(request.mock.calls).toEqual([[{
    url: '/api/docker/network/container', method: 'POST', data: { networkName: 'bridge', containerName: 'api' }, headers: {},
  }]]);
  expect(fetch).not.toHaveBeenCalled();
});

const imageId = 'sha256:' + 'a'.repeat(64);
const scanResult = { scanId:'revision', timeStamp:'now', saved:false, vulnerabilites:{}, everything:[], provenance:{
  engine:'osv', version:osvVersion, source:osvSource, configuration:osvConfig, image:imageId, archiveIdentity:imageId,
  platform:'linux/amd64', discoveredAt:1, completedAt:2, coverage:'discovered-package-versions',
  completeness:'queried', freshness:'unknown', discovered:1, queried:1, skipped:0, extractionWarnings:false,
} };

test.each([['scan', false], ['rescan', true]])('Desktop %s cancels promptly using a unique request token', async (route, force) => {
  const pending = new Promise(() => {});
  const request = jest.fn(({url}) => url.endsWith('/cancel') ? Promise.resolve() : pending);
  createDockerDesktopClient.mockReturnValue({ extension: { vm: { service: { request } } } });
  const first = new AbortController(), second = new AbortController();
  const a = ImageService.scan('web:v1', 'now', force, first.signal, imageId);
  const b = ImageService.scan('web:v1', 'now', force, second.signal, imageId);
  const [startA, startB] = request.mock.calls.map(([call]) => call);
  expect(startA.url).toBe('/api/docker/image/' + route);
  expect(startA.data.token).toMatch(/^[a-f0-9-]{36}$/);
  expect(startB.data.token).not.toBe(startA.data.token);
  first.abort();
  await expect(a).rejects.toMatchObject({ name:'AbortError' });
  expect(request.mock.calls[2][0]).toMatchObject({ url:'/api/docker/image/scan/cancel', data:{token:startA.data.token} });
  second.abort();
  await expect(b).rejects.toMatchObject({ name:'AbortError' });
  expect(request.mock.calls[3][0].data).toEqual({token:startB.data.token});
});

test('a completed Desktop scan removes the abort listener', async () => {
  const request = jest.fn().mockResolvedValue(scanResult);
  createDockerDesktopClient.mockReturnValue({ extension: { vm: { service: { request } } } });
  const lifetime = new AbortController();
  await expect(ImageService.scan('web:v1', 'now', false, lifetime.signal, imageId)).resolves.toEqual(scanResult);
  lifetime.abort();
  await Promise.resolve();
  expect(request).toHaveBeenCalledTimes(1);
});

test('browser scan uses the fetch abort signal', async () => {
  createDockerDesktopClient.mockReturnValue(null);
  await unlock();
  const lifetime = new AbortController();
  fetch.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
    expect(options.signal).toBe(lifetime.signal);
    expect(JSON.parse(options.body)).not.toHaveProperty('token');
    options.signal.addEventListener('abort', () => reject(options.signal.reason), { once:true });
  }));
  const pending = ImageService.scan('web:v1', 'now', false, lifetime.signal, imageId);
  lifetime.abort();
  await expect(pending).rejects.toMatchObject({ name:'AbortError' });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('browser fallback serializes request data and preserves the response', async () => {
  createDockerDesktopClient.mockImplementation(() => { throw new Error('browser'); });
  const token = await unlock();
  fetch.mockResolvedValue({ ok: true, json: async () => ({ hash: 'fixture' }) });
  await expect(ddClientRequest('/api/docker/network', 'POST', { networkName: 'demo' })).resolves.toEqual({ hash: 'fixture' });
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, options] = fetch.mock.calls[0];
  expect(url).toBe(window.location.origin + '/api/docker/network');
  expect(options).toMatchObject({ method: 'POST', body: '{"networkName":"demo"}',
    mode: 'same-origin', redirect: 'error', credentials: 'omit', cache: 'no-store' });
  expect(options.headers.get('Content-Type')).toBe('application/json');
  expect(options.headers.get('Authorization') === 'Bearer ' + token).toBe(true);
});

test('browser fallback exposes HTTP status and the backend error message', async () => {
  createDockerDesktopClient.mockReturnValue(null);
  await unlock();
  fetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({ message: 'fixture error' }) });
  await expect(ddClientRequest('/api/fixture')).rejects.toMatchObject({ statusCode: 500, message: 'fixture error' });
});

test('a broken inventory response cannot look like a successful empty mutation', async () => {
  createDockerDesktopClient.mockReturnValue(null);
  await unlock();
  const json = async () => { throw new SyntaxError('Incomplete response'); };
  fetch.mockResolvedValueOnce({ ok: true, headers: new Headers({ 'Content-Type': 'application/json' }), json });
  await expect(ddClientRequest('/api/docker/container/running')).rejects.toThrow('Incomplete response');
  fetch.mockResolvedValueOnce({ ok: true, status: 204, headers: new Headers(), json });
  await expect(ddClientRequest('/api/docker/container/web', 'DELETE')).resolves.toBe('no json');
});

test.each(['https://example.org/api/test', '//example.org/api/test', '/api/../assets/test'])(
  'the browser transport refuses a destination outside the API', async destination => {
    createDockerDesktopClient.mockReturnValue(null);
    await unlock();
    await expect(ddClientRequest(destination)).rejects.toThrow('Invalid Docketeer API destination');
    expect(fetch).not.toHaveBeenCalled();
  }
);

test('a late 401 from the previous instance cannot discard the replacement session', async () => {
  createDockerDesktopClient.mockReturnValue(null);
  await unlock();
  let rejectOld;
  fetch.mockImplementationOnce(() => new Promise(resolve => { rejectOld = resolve; }));
  const { browserRequest, hasBrowserSession } = require('../../../ui/src/models/browserSession');
  const previous = browserRequest('/api/docker/container/running', {});
  await unlock();
  rejectOld({ status: 401 });
  await previous;
  expect(hasBrowserSession()).toBe(true);
});

test.each([
  ['container', id => ContainerService.removeContainer(id)], ['volume', id => VolumeService.removeVolume(id)],
  ['image', id => ImageService.removeImage(id)], ['network/resource', id => NetworkService.deleteNetwork(id)],
])('%s removals keep the selected resource in a single URL segment', async (family, remove) => {
  const request = jest.fn().mockResolvedValue(undefined);
  createDockerDesktopClient.mockReturnValue({ extension: { vm: { service: { request } } } });
  await remove('group/item');
  expect(request.mock.calls[0][0].url).toBe('/api/docker/' + family + '/group%2Fitem');
  for (const name of ['', '.', '..']) await expect(remove(name)).resolves.toBe(false);
  expect(request).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
});

const inventoryCases = [
  [() => ContainerService.getRunningContainers(), { ID: 'c1', Names: 'web', Networks: ['bridge'] }, { ID: 'c1', Names: 'web', Networks: [3] }],
  [() => ContainerService.getStoppedContainers(), { ID: 'c1', Names: 'web', Networks: 'bridge' }, { ID: 'c1' }],
  [() => VolumeService.getContainersOnVolume('data'), { ID: 'c1', Names: 'db' }, { ID: 'c1', Names: 'db', Image: {} }],
  [() => VolumeService.getAllVolumes(), { Name: 'data' }, { Name: [] }],
  [() => ImageService.getImages(), { ID: 'i1', Repository: 'web', Tag: 'v1' }, { ID: 'i1', Repository: 'web', Tag: 'v1', Vulnerabilities: {} }],
  [() => NetworkService.getAllContainersOnAllNetworks(), { networkId: 'a'.repeat(64), networkName: 'demo', containers: [{ ID: 'c1', Name: 'web' }] },
    { networkId: 'a'.repeat(64), networkName: 'demo', containers: [{ ID: 'c1', Name: 'web', IPv4Address: 4 }] }],
];
test.each(['Desktop', 'browser'])('%s services validate inventory before consumers see the records', async transport => {
  const read = jest.fn();
  if (transport === 'Desktop') {
    createDockerDesktopClient.mockReturnValue({ extension: { vm: { service: { request: read } } } });
  } else {
    createDockerDesktopClient.mockReturnValue(null);
    await unlock();
    fetch.mockImplementation(async () => ({ ok: true, headers: new Headers({ 'Content-Type': 'application/json' }), json: read }));
  }
  for (const [load, row, invalid] of inventoryCases) {
    read.mockResolvedValueOnce([row]).mockResolvedValueOnce([]).mockResolvedValueOnce([row, invalid]).mockResolvedValueOnce({});
    await expect(load()).resolves.toEqual([row]);
    await expect(load()).resolves.toEqual([]);
    await expect(load()).rejects.toThrow('Invalid inventory result');
    await expect(load()).rejects.toThrow('Invalid inventory result');
  }
});

test('missing network identity cannot substitute a mutable display name', async () => {
  const request = jest.fn().mockResolvedValue([{ networkName: 'demo', containers: [] }]);
  createDockerDesktopClient.mockReturnValue({ extension: { vm: { service: { request } } } });
  await expect(NetworkService.getAllContainersOnAllNetworks()).rejects.toThrow('Invalid inventory result');
  expect(request).toHaveBeenCalledTimes(1);
});

test('unrecognized browser error details stay out of the public error', async () => {
  createDockerDesktopClient.mockReturnValue(null);
  await unlock();
  fetch.mockResolvedValueOnce({ ok: false, status: 502, statusText: 'Bad Gateway', json: async () => ({ diagnostics: 'private details' }) });
  await expect(ddClientRequest('/api/fixture')).rejects.toMatchObject({ statusCode: 502, message: 'Bad Gateway' });
});

test('save acknowledgement must contain an explicit boolean', async () => {
  const request = jest.fn().mockResolvedValueOnce({ saved: 'no' }).mockResolvedValueOnce({ saved: true });
  createDockerDesktopClient.mockReturnValue({ extension: { vm: { service: { request } } } });
  const save = () => ImageService.saveScan([], 'now', new AbortController().signal);
  await expect(save()).rejects.toThrow('Invalid scan save response');
  await expect(save()).resolves.toEqual({ saved: true });
});

test('a packaged target conflict reports actionable local guidance even when the SDK omits the HTTP body', async () => {
  const failure = { statusCode: 409, message: 'Conflict' };
  const request = jest.fn().mockImplementation(async ({ url }) => {
    if (url === '/api/docker/system/target') return { unsupported: true };
    throw failure;
  });
  const toast = { error: jest.fn() };
  createDockerDesktopClient.mockReturnValue({ extension: { vm: { service: { request } } }, desktopUI: { toast } });
  const results = await Promise.allSettled([1,2].map(() => ddClientRequest('/api/docker/network/resource/fixture', 'DELETE')));
  expect(results.every(result => result.status === 'rejected' && result.reason === failure)).toBe(true);
  expect(toast.error).toHaveBeenCalledTimes(1);
  expect(toast.error.mock.calls[0][0]).toContain('unix:///var/run/docker.sock');
  expect(request.mock.calls.filter(([options]) => options.url.endsWith('/target'))).toHaveLength(1);
});
