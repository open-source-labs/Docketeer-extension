const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { serve } = require('../support/route-server.cjs');
jest.mock('../../../backend/controllers/docker/containerSample', () => ({ readSample: jest.fn() }));
const { readSample } = require('../../../backend/controllers/docker/containerSample');
const { createApp } = require('../../../backend/app');
const send = serve(() => createApp(false));
const path = '/api/docker/container/stats';

test('cancellation closes only the matching active read and reserves capacity for interactive operations', async () => {
  const calls = [];
  const started = Promise.withResolvers();
  readSample.mockImplementation(async owner => {
    calls.push(owner);
    if (calls.length === 4) started.resolve();
    await once(owner, 'close');
    return null;
  });
  const tokens = Array.from({ length: 4 }, () => randomUUID());
  const body = token => ({ token, id: 'a'.repeat(12) });
  const pending = tokens.map(token => send('POST', path, body(token)).then(result => result.status, error => error.code));
  try {
    await started.promise;
    expect((await send('POST', path, body(randomUUID()))).status).toBe(503);
    expect((await send('POST', path, body(tokens[0]))).status).toBe(409);
    expect((await send('POST', path + '/cancel', { token: tokens[0] })).status).toBe(204);
    expect(await pending[0]).toBe('ECONNRESET');
    expect(calls.slice(1).every(owner => !owner.destroyed)).toBe(true);
  } finally {
    await Promise.all(tokens.slice(1).map(token => send('POST', path + '/cancel', { token })));
    await Promise.all(pending);
  }
});

test('malformed identifiers and cancellation arriving before a delayed SDK request never reach Docker', async () => {
  const token = randomUUID();
  expect((await send('POST', path + '/cancel', { token })).status).toBe(204);
  expect((await send('POST', path, { token, id: 'b'.repeat(64) })).status).toBe(409);
  expect((await send('POST', path, { token: randomUUID(), id: 'name' })).status).toBe(400);
  expect((await send('POST', path + '/cancel', { token: 'invalid' })).status).toBe(400);
  expect(readSample).not.toHaveBeenCalled();
});
