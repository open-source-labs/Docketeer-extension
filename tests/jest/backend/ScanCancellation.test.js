const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { serve } = require('../support/route-server.cjs');
jest.mock('../../../backend/controllers/osv/job', () => ({ readInventory: jest.fn() }));
jest.mock('../../../backend/controllers/osv/service', () => ({ queryInventory: jest.fn() }));
const { readInventory } = require('../../../backend/controllers/osv/job');
const { queryInventory } = require('../../../backend/controllers/osv/service');
const { inspect } = require('../../../backend/controllers/docker/engine');
const { createApp } = require('../../../backend/app');

const send = serve(() => createApp(false));
const credential = randomBytes(32).toString('hex');
const browser = serve(() => createApp(true, credential), true);
const image = 'sha256:' + 'a'.repeat(64);
const base = '/api/docker/image/';
const body = scanName => ({ scanName, imageId:image, timeStamp:'now', disclosure:'osv-package-metadata' });
const snapshot = () => ({ inventory:{packages:['fixture'],unsupported:0,extractionWarnings:false},
  platform:'linux/amd64', archiveIdentity:image, discoveredAt:Date.now(), stages:{exportMs:0,discoveryMs:0,cached:false} });

beforeEach(() => {
  inspect.mockReset().mockResolvedValue({Id:image});
  queryInventory.mockReset().mockResolvedValue({everything:[],queried:1,skipped:0});
});

test('an early token cancellation prevents delayed Desktop scan and rescan dispatch', async () => {
  const token = randomUUID();
  expect((await send('POST', base + 'scan/cancel', {token})).status).toBe(204);
  for (const route of ['scan', 'rescan']) {
    expect((await send('POST', base + route, {...body('early:v1'), token})).status).toBe(409);
  }
  expect((await send('POST', base + 'scan/cancel', {token:'invalid'})).status).toBe(400);
  expect(inspect).not.toHaveBeenCalled();
});

test('cancel targets only its active SDK request, including a forced rescan', async () => {
  const first = randomUUID(), second = randomUUID();
  const held = Promise.withResolvers(), started = Promise.withResolvers();
  readInventory.mockImplementationOnce(owner => { started.resolve(owner); return held.promise; });
  const input = body('shared:v1');
  const a = send('POST', base + 'rescan', {...input, token:first}).catch(error => error.code);
  const owner = await started.promise;
  expect((await send('POST', base + 'scan', {...input, token:first})).status).toBe(409);
  const inspected = Promise.withResolvers();
  inspect.mockImplementationOnce(async () => { inspected.resolve(); return {Id:image}; });
  const b = send('POST', base + 'scan', {...input, token:second});
  await inspected.promise;
  await new Promise(resolve => setImmediate(resolve));
  try {
    expect((await send('POST', base + 'scan/cancel', {token:first})).status).toBe(204);
    expect(await a).toBe('ECONNRESET');
    expect(owner.destroyed).toBe(false);
  } finally {
    held.resolve(snapshot());
    expect((await b).status).toBe(200);
  }
  expect(readInventory).toHaveBeenCalledTimes(1);
});

test('browser fetch disconnect cancels its unfinished scan through the HTTP response', async () => {
  const signal = new AbortController();
  const held = Promise.withResolvers(), started = Promise.withResolvers();
  readInventory.mockImplementationOnce(owner => { started.resolve(owner); return held.promise; });
  const pending = browser('POST', base + 'scan', body('browser:v1'), {
    Host:'localhost:4000', Authorization:'Bearer ' + credential,
  }, signal.signal).catch(error => error.code);
  const owner = await started.promise;
  const closed = once(owner, 'close');
  signal.abort();
  try {
    expect(await pending).toBe('ABORT_ERR');
    await closed;
    expect(owner.destroyed).toBe(true);
  } finally { held.resolve(snapshot()); }
  expect(queryInventory).not.toHaveBeenCalled();
});
