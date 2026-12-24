const { readLogs } = require('../../../backend/controllers/docker/logStream');
const { engineRequest, inspect } = require('../../../backend/controllers/docker/engine');
const { createApp } = require('../../../backend/app');
const { serve } = require('../support/route-server.cjs');

const request = serve(() => createApp(false));
const endpoint = '/api/docker/';
test.each([
  ['POST', 'container/start', { id: '-a' }],
  ['POST', 'container/stop', { id: 'worker;two' }],
  ['GET', 'container/-a/inspect'],
  ['GET', 'image/-f/inspect'],
  ['GET', 'image/stable/inspect?format=json'],
  ['POST', 'container/start', { id: 'worker', arguments: [] }],
  ['DELETE', 'container/-v'],
  ['GET', 'container/logs?containerNames=api,-other'],
  ['GET', 'container/logs?containerNames=api&stop=null'],
  ['GET', 'container/logs?containerNames=api&start=2026-02-31'],
  ['GET', 'container/logs?containerNames=api&start=2026-01-01T24:00:00Z'],
  ['GET', 'container/logs?containerNames=api&start=2026-01-01T00:00:00.000000009Z&stop=2026-01-01T00:00:00.000000008Z'],
  ['GET', 'container/logs?containerNames=api&offset=841'],
  ['GET', 'container/logs?containerNames=api&start=2026-01-02&stop=2026-01-01'],
  ['GET', 'container/logs?containerNames=api&offset=1&offset=2'],
  ['GET', 'container/running?filter=1'],
  ['POST', 'image/scan', { scanName: 'file:./fixture', timeStamp: 'now' }],
  ['POST', 'image/scan', { scanName: 'web:v1' }],
  ['POST', 'image/rescan', { scanName: 'server/thing@sha256:bad', timeStamp: 'now' }],
  ['POST', 'image/run', { imageName: 'web', tag: '-bad', containerName: 'web' }],
  ['POST', 'image/run', { imageName: 'web:v2', tag: 'second', containerName: 'web' }],
  ['POST', 'image/run', { imageName: 'web', containerName: 'x' }],
  ['POST', 'network', { networkName: '-bad' }],
  ['DELETE', 'network/removeContainer?containerName=web'],
  ['GET', 'volume/-f/containers'],
  ['DELETE', 'system/prune?all=true'],
  ['DELETE', 'system/prune?' + '&'.repeat(1000) + 'extra=true'],
])('%s %s rejects invalid input before any external operation', async (method, path, ...body) => {
  // Two-argument cases must not look like Jest's done-callback form.
  expect((await request(method, endpoint + path, ...body)).status).toBe(400);
  expect(inspect).not.toHaveBeenCalled();
  expect(engineRequest).not.toHaveBeenCalled();
});

test('a Docker network name with punctuation stays one positional argument', async () => {
  const networkName = 'qa; team (blue)';
  engineRequest.mockResolvedValueOnce(Buffer.from(JSON.stringify({ Id: 'a'.repeat(64) })));
  expect((await request('POST', endpoint + 'network', { networkName })).status).toBe(201);
  expect(engineRequest.mock.calls).toEqual([[expect.anything(), 'POST', '/networks/create', [201], { Name: networkName }]]);
});

test('a slash-prefixed container name and explicit log time zone retain their meaning', async () => {
  readLogs.mockResolvedValueOnce({ stdout: '', stderr: '' });
  const params = new URLSearchParams({ containerNames: '/api.v2', offset: '300', start: '2026-01-01T04:05:06.000000002+02:00' });
  const response = await request('GET', endpoint + 'container/logs?' + params);
  expect(response.status).toBe(200);
  expect(readLogs.mock.calls).toEqual([[expect.anything(), '/api.v2', '2026-01-01T02:05:06.000000002Z', undefined]]);
});

test('UTC log bounds retain nanoseconds when the client requests a fixed display offset', async () => {
  const stamp = '2026-01-01T02:05:06.000000009Z';
  readLogs.mockResolvedValueOnce({ stdout: stamp + ' message', stderr: '' });
  const response = await request('GET', endpoint + 'container/logs?' + new URLSearchParams({
    containerNames: 'api', offset: '300', start: stamp,
  }));
  expect(response.status).toBe(200);
  expect(readLogs.mock.calls).toEqual([[expect.anything(), 'api', stamp, undefined]]);
  expect(JSON.parse(response.text).stdout[0].timeStamp).toBe('2025-12-31 21:05:06');
});

test.each([['GET', 'image/demo'], ['DELETE', 'network/demo']])(
  '%s %s retired alias has no Engine side effect', async (method, path) => {
    expect((await request(method, endpoint + path)).status).toBe(404);
    expect(inspect).not.toHaveBeenCalled();
    expect(engineRequest).not.toHaveBeenCalled();
  });

test('a later missing container fails the log batch without returning partial data', async () => {
  const { CommandError } = require('../../../backend/controllers/operation');
  readLogs.mockResolvedValueOnce({ stdout: '2026-01-01T00:00:00.000000000Z first', stderr: '' })
    .mockRejectedValueOnce(new CommandError(404, 'Resource not found'));
  const response = await request('GET', endpoint + 'container/logs?containerNames=one,two,three');
  expect(response.status).toBe(404);
  expect(JSON.parse(response.text)).toBe('Resource not found');
  expect(readLogs).toHaveBeenCalledTimes(2);
});

test('expanded JSON logs obey the response budget and a partial batch never reports success', async () => {
  const line = '2026-01-01T00:00:00.000000000Z log\n';
  readLogs.mockResolvedValueOnce({ stdout: line.repeat(4200), stderr: '' });
  const result = await request('GET', endpoint + 'container/logs?containerNames=' + 'a'.repeat(4000) + ',second');
  expect(result.status).toBe(502);
  expect(JSON.parse(result.text)).toBe('Log response limit exceeded');
  expect(readLogs).toHaveBeenCalledTimes(1);
});

test('oversize command bodies fail before dispatch', async () => {
  expect((await request('POST', endpoint + 'container/start', { id: 'a'.repeat(65536) })).status).toBe(413);
  expect(inspect).not.toHaveBeenCalled();
  expect(engineRequest).not.toHaveBeenCalled();
});

test.each([
  'registry.example:5443/team/web__api:Build-2.1',
  '[2001:db8::1]:5000/team/api@sha256:' + 'a'.repeat(64),
  'api:v2@sha256:' + 'b'.repeat(64), 'a'.repeat(12),
])('scan keeps %s as one Docker image operand', async scanName => {
  inspect.mockResolvedValueOnce({ Id: 'invalid' });
  const result = await request('POST', endpoint + 'image/rescan', {
    scanName, imageId: 'sha256:' + 'a'.repeat(64), timeStamp: 'now', disclosure: 'osv-package-metadata',
  });
  expect(result.status).toBe(502);
  expect(inspect.mock.calls[0].slice(1)).toEqual(['image', scanName]);
});

test('multiple log selections preserve timestamp options and separate output streams', async () => {
  const stamp = '2026-11-22T12:00:00.000000000Z ';
  readLogs.mockResolvedValueOnce({ stdout: stamp + 'out', stderr: stamp + 'err' })
    .mockResolvedValueOnce({ stdout: '', stderr: '' });
  const result = await request('GET', endpoint +
    'container/logs?containerNames=api_1.2,job-2&start=2026-11-22T10:00:00Z&offset=0');
  expect(result.status).toBe(200);
  expect(JSON.parse(result.text)).toEqual({
    stdout: [{ containerName: 'api_1.2', timeStamp: '2026-11-22 12:00:00', logMsg: 'out' }],
    stderr: [{ containerName: 'api_1.2', timeStamp: '2026-11-22 12:00:00', logMsg: 'err' }],
  });
  for (const [index, name] of ['api_1.2', 'job-2'].entries()) {
    expect(readLogs).toHaveBeenNthCalledWith(index + 1, expect.anything(), name, '2026-11-22T10:00:00Z', undefined);
  }
});

test('removed URL-opening endpoint has no backend effect', async () => {
  expect((await request('POST', endpoint + 'image/openlink', { link: 'https://example.org' })).status).toBe(404);
  expect(inspect).not.toHaveBeenCalled();
  expect(engineRequest).not.toHaveBeenCalled();
});

test('a nonempty unsupported body cannot trigger a fixed destructive command', async () => {
  const result = await request('DELETE', endpoint + 'system/prune', 'unexpected', { 'Content-Type': 'text/plain' });
  expect(result.status).toBe(415);
  expect(inspect).not.toHaveBeenCalled();
  expect(engineRequest).not.toHaveBeenCalled();
});

test('a bodyless removal accepts an explicit zero content length', async () => {
  engineRequest.mockResolvedValueOnce(Buffer.alloc(0));
  const result = await request('DELETE', endpoint + 'container/worker', undefined, {
    'Content-Length': '0', 'Content-Type': 'application/octet-stream',
  });
  expect(result.status).toBe(204);
  expect(engineRequest.mock.calls).toEqual([[expect.anything(), 'DELETE', '/containers/worker', [204]]]);
});

test('a digest-pinned image can run without appending a second tag', async () => {
  const imageName = 'registry.example/team/web@sha256:' + 'a'.repeat(64);
  const { runImage } = require('../../../backend/controllers/docker/runImage');
  runImage.mockResolvedValueOnce();
  expect((await request('POST', endpoint + 'image/run', { imageName, containerName: 'web_2' })).status).toBe(201);
  expect(runImage.mock.calls).toEqual([[expect.anything(), 'web_2', imageName, false, undefined]]);
});
