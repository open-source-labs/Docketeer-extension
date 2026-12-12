const { container, json } = require('../support/engine-inventory.cjs');
const { prune } = require('../../../backend/controllers/docker/prune');
const { engineRequest } = require('../../../backend/controllers/docker/engine');
const { createApp } = require('../../../backend/app');
const { serve } = require('../support/route-server.cjs');

const { randomBytes } = require('node:crypto');
const token = randomBytes(32).toString('hex');
const authority = { Host: 'localhost:4000', Origin: 'http://localhost:4000' };
const authorized = { ...authority, Authorization: 'Bearer ' + token };

const desktopTcp = serve(() => createApp(false), true);
const browser = serve(() => createApp(true, token), true);
const path = '/api/docker/system/prune';
test('forwarding headers cannot select Desktop trust on a TCP listener', async () => {
  const result = await desktopTcp('DELETE', path, undefined, { Host: 'localhost:4000',
    'X-Forwarded-For': '127.0.0.1', 'X-Forwarded-Host': 'localhost:4000', 'X-Transport': 'desktop' });
  expect(result.status).toBe(403);
  expect(engineRequest).not.toHaveBeenCalled();
  expect(prune).not.toHaveBeenCalled();
});

test.each([
  { Host: 'unexpected.test:4000' }, { Host: 'localhost:4000', Origin: 'null' },
  { Host: 'localhost:3000', Origin: 'http://localhost:4000' },
  { Host: 'localhost:4000', Origin: 'https://other.test' },
  { Host: 'localhost:4000', 'Sec-Fetch-Site': 'cross-site' },
])('rejects an untrusted browser authority before dispatch (%j)', async headers => {
  expect((await browser('DELETE', path, undefined, { ...authorized, ...headers })).status).toBe(403);
  expect(engineRequest).not.toHaveBeenCalled();
  expect(prune).not.toHaveBeenCalled();
});

test('the browser guard also precedes inventory reads and saved snapshot access', async () => {
  const headers = { Host: 'localhost:4000', Origin: 'https://other.test' };
  expect((await browser('GET', '/api/docker/image', undefined, headers)).status).toBe(403);
  expect((await browser('GET', '/api/docker/image/history/osv', undefined, headers)).status).toBe(403);
  expect(engineRequest).not.toHaveBeenCalled();
  expect(prune).not.toHaveBeenCalled();
});

test.each([undefined, '', 'short', 'x'.repeat(64)])('invalid browser configuration fails during construction', value => {
  expect(() => createApp(true, value)).toThrow('Missing or invalid browser credential');
});

test.each([
  ['DELETE', '/api/docker/system/prune'],
  ['DELETE', '/api/docker/network/prune'],
  ['DELETE', '/api/docker/image/web'],
  ['DELETE', '/api/docker/volume/data'],
  ['DELETE', '/api/docker/container/web'],
  ['GET', '/api/docker/image'],
  ['GET', '/api/docker/container/worker/inspect'],
  ['GET', '/api/docker/image/web/inspect'],
  ['POST', '/api/docker/image/savescan'],
  ['POST', '/api/test/cpu-stress?duration=0'],
  ['GET', '/api/docker/image/history/osv'],
])('%s %s rejects missing and incorrect credentials before side effects', async (method, url) => {
  for (const headers of [authority, { ...authority, Authorization: 'Bearer ' + randomBytes(32).toString('hex') }]) {
    expect((await browser(method, url, undefined, headers)).status).toBe(401);
  }
  expect(engineRequest).not.toHaveBeenCalled();
  expect(prune).not.toHaveBeenCalled();
});

test('verifying the token has no side effect and an authorized mutation runs once', async () => {
  expect((await browser('POST', '/api/session', undefined, authorized)).status).toBe(204);
  expect(engineRequest).not.toHaveBeenCalled();
  expect(prune).not.toHaveBeenCalled();
  prune.mockResolvedValueOnce();
  expect((await browser('DELETE', path, undefined, authorized)).status).toBe(204);
  expect(prune.mock.calls).toEqual([[expect.anything(), 'system']]);
});

test('browser headers, cookies and request bodies cannot substitute for the bearer header', async () => {
  const headers = { ...authority, 'X-Transport': 'desktop', 'X-Forwarded-For': '127.0.0.1', Cookie: 'session=' + token };
  expect((await browser('POST', '/api/session', { token }, headers)).status).toBe(401);
  expect(engineRequest).not.toHaveBeenCalled();
  expect(prune).not.toHaveBeenCalled();
});

test('authorization precedes the command body size check', async () => {
  const body = { id: 'a'.repeat(65536) };
  expect((await browser('POST', '/api/docker/container/start', body, authority)).status).toBe(401);
  expect((await browser('POST', '/api/docker/container/start', body, authorized)).status).toBe(413);
  expect(engineRequest).not.toHaveBeenCalled();
  expect(prune).not.toHaveBeenCalled();
});

test('authorized browser inventory uses the existing read contract', async () => {
  engineRequest.mockResolvedValueOnce(json([container('a', 'worker')]));
  const result = await browser('GET', '/api/docker/container/running', undefined, authorized);
  expect(result.status).toBe(200);
  expect(JSON.parse(result.text)[0]).toMatchObject({ ID: 'a'.repeat(12), Names: 'worker' });
});

test('malformed JSON reaches the parser only after browser authorization', async () => {
  const body = Buffer.from('{"id":');
  const path = '/api/docker/container/start';
  expect((await browser('POST', '/missing', body, authority)).status).toBe(404);
  expect((await browser('POST', path, body, authority)).status).toBe(401);
  const response = await browser('POST', path, body, authorized);
  expect(response.status).toBe(400);
  expect(JSON.parse(response.text)).toEqual({ error: 'Invalid request' });
  expect(engineRequest).not.toHaveBeenCalled();
  expect(prune).not.toHaveBeenCalled();
});

test('authorized URL-encoded commands retain the single-field request contract', async () => {
  engineRequest.mockResolvedValueOnce(Buffer.alloc(0));
  const headers = { ...authorized, 'Content-Type': 'application/x-www-form-urlencoded' };
  const path = '/api/docker/container/start';
  expect((await browser('POST', path, Buffer.from('id=worker&id=other'), headers)).status).toBe(400);
  expect((await browser('POST', path, Buffer.from('id=worker'), headers)).status).toBe(201);
  expect(engineRequest.mock.calls).toEqual([[expect.anything(), 'POST', '/containers/worker/start', [204, 304]]]);
});

test('the unused volume POST returns the existing API 404', async () => {
  expect((await browser('POST', '/api/docker/volume/remove', undefined, authorized)).status).toBe(404);
  expect(engineRequest).not.toHaveBeenCalled();
  expect(prune).not.toHaveBeenCalled();
});

test('inventory HEAD and conditional GET use the same validator as GET', async () => {
  const path = '/api/docker/container/running';
  engineRequest.mockResolvedValue(json([]));
  const read = await browser('GET', path, undefined, authorized);
  const head = await browser('HEAD', path, undefined, authorized);
  expect(head.text).toBe('');
  expect(head.headers['content-length']).toBe(String(Buffer.byteLength(read.text)));
  expect(head.headers.etag).toBe(read.headers.etag);
  const cached = await browser('GET', path, undefined, { ...authorized, 'If-None-Match': read.headers.etag });
  expect(cached).toMatchObject({ status: 304, text: '' });
  expect(cached.headers.etag).toBe(head.headers.etag);
});

test('OPTIONS describes the matching Docker routes without running a command', async () => {
  for (const [path, methods] of [['container/running', 'DELETE, GET, HEAD'], ['container/stats', 'POST']]) {
    const result = await browser('OPTIONS', '/api/docker/' + path, undefined, authorized);
    expect(result).toMatchObject({ status: 200, text: methods, headers: { allow: methods } });
  }
  expect(engineRequest).not.toHaveBeenCalled();
});

test.each([
  { 'Content-Encoding': 'unknown' },
  { 'Content-Type': 'application/json; charset=unknown' },
])('unsupported request encodings are rejected without dispatch (%j)', async headers => {
  const reply = await browser('POST', '/api/docker/container/start', { id: 'worker' }, { ...authorized, ...headers });
  expect(reply.status).toBe(415);
  expect(engineRequest).not.toHaveBeenCalled();
});

test('the command limit applies to decompressed bytes and reports 413 to the writer', async () => {
  const { gzipSync } = require('node:zlib');
  const path = '/api/docker/container/start';
  const payload = gzipSync(Buffer.alloc(128 * 1024, 32));
  const reply = await browser('POST', path, payload, { ...authorized, 'Content-Encoding': 'gzip' });
  expect(reply).toMatchObject({ status: 413, text: '{"error":"Request too large"}' });
  expect(engineRequest).not.toHaveBeenCalled();
});

test('scan JSON has a separate byte limit and rejects corrupt compressed data', async () => {
  const { gzipSync } = require('node:zlib');
  const path = '/api/docker/image/savescan';
  const headers = { ...authorized, 'Content-Encoding': 'gzip' };
  const report = gzipSync(Buffer.from(' '.repeat(70 * 1024) + '{}'));
  const reply = await browser('POST', path, report, headers);
  expect(reply).toMatchObject({ status: 400, text: '{"error":"Invalid scan record"}' });
  const invalid = await browser('POST', path, Buffer.from('invalid gzip'), headers);
  expect(invalid).toMatchObject({ status: 400, text: '{"error":"Invalid request"}' });
});
