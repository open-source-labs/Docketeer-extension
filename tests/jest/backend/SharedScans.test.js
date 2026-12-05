const { inspect } = require('../../../backend/controllers/docker/engine');
const { EventEmitter } = require('node:events');
jest.mock('../../../backend/controllers/osv/job', () => ({ withInventory: jest.fn() }));
const { withInventory } = require('../../../backend/controllers/osv/job');
const { CommandError } = require('../../../backend/controllers/operation');
const { scanImage, stopScans } = require('../../../backend/controllers/osv/scan');
const image = 'sha256:' + 'a'.repeat(64);
const other = 'sha256:' + 'b'.repeat(64);
const lifetime = () => Object.assign(new EventEmitter(), { destroyed: false });
const close = req => { req.destroyed = true; req.emit('close'); };
const payload = (id = image, cache = true) => ({
  scan: { scanId: require('node:crypto').randomUUID(), timeStamp: 'now', saved: false, everything: [],
    vulnerabilites: {}, provenance: { image:id, completeness: cache ? 'queried':'partial' } },
  validUntil: cache ? Date.now()+60000 : 0,
});
const tick = () => new Promise(resolve => setImmediate(resolve));
let name, children;
beforeEach(() => {
  name = expect.getState().currentTestName;
  children = [];
  inspect.mockReset().mockResolvedValue({ Id: image });
  withInventory.mockImplementation((owner, id) => {
    const child = Promise.withResolvers();
    children.push({ ...child, owner, id });
    return child.promise;
  });
});
function read(req = lifetime(), force = false, tag = name, id) { return scanImage(tag, 'now', id, force, req); }
async function done(index = 0) { await tick(); children[index].resolve(payload()); }
test('eight equivalent requests share one scanner and one revision', async () => {
  const requests = Array.from({length: 8}, lifetime);
  const pending = Promise.all(requests.map(req => read(req)));
  await done();
  const results = await pending;
  expect(new Set(results.map(r => r.scanId)).size).toBe(1);
  expect((await read()).scanId).toBe(results[0].scanId);
  expect(children).toHaveLength(1);
  expect(requests.every(req => req.listenerCount('close') === 0)).toBe(true);
});
test('one disconnect leaves the child alive and a later caller can join', async () => {
  const a = lifetime();
  const first = expect(read(a)).rejects.toMatchObject({ status: 499 });
  const second = read();
  await tick(); close(a); await first;
  const third = read();
  await done();
  expect(await second).toEqual(await third);
  expect(children[0].owner.destroyed).toBe(false);
  expect(children).toHaveLength(1);
});
test('last disconnect stops shared work and an arrival during teardown can retry', async () => {
  const a = lifetime(), b = lifetime();
  const abandoned = Promise.allSettled([read(a), read(b)]);
  await tick(); close(a); close(b);
  expect(children[0].owner.destroyed).toBe(true);
  const retry = read(); await done(1);
  const fresh = await retry;
  children[0].resolve(payload());
  expect((await abandoned).every(r => r.reason.status === 499)).toBe(true);
  expect((await read()).scanId).toBe(fresh.scanId);
});
test('a shared scanner failure is delivered to all waiters and permits retry', async () => {
  const pending = Promise.allSettled([read(), read()]);
  await tick(); children[0].reject(new CommandError(500, 'scanner failed'));
  expect((await pending).every(r => r.reason.status === 500)).toBe(true);
  const retry = read(); await done(1); expect((await retry).saved).toBe(false);
});
test('forced rescan supersedes a miss, ordinary requests join the new revision', async () => {
  const old = Promise.allSettled([read(), read()]);
  await tick();
  const force = read(lifetime(), true); const ordinary = read();
  await done(1);
  expect((await old).every(r => r.reason.status === 409)).toBe(true);
  expect(children[0].owner.destroyed).toBe(true);
  children[0].resolve(payload());
  const result = await force;
  expect(await ordinary).toEqual(result);
  expect(await read()).toEqual(result);
});
test('slow identity resolution on an earlier forced request cannot supersede the latest', async () => {
  const held = Promise.withResolvers();
  inspect.mockReturnValueOnce(held.promise);
  const older = expect(read(lifetime(), true)).rejects.toMatchObject({status:409});
  const newer = read(lifetime(), true); await done();
  held.resolve({ Id: image }); await older;
  expect(await read()).toEqual(await newer);
});
test('tag aliases of one image retain independent historical row revisions', async () => {
  const a = read(); const b = read(lifetime(), false, name + ':alias');
  await done(); await done(1);
  expect((await a).scanId).not.toBe((await b).scanId);
  expect(children.every(c => c.id === image)).toBe(true);
});
test('untagged content, retagging, deletion and recreation preserve selected identity', async () => {
  const first = read(lifetime(), false, image, image); await done(); await first;
  const tagged = read(); await done(1); await tagged;
  inspect.mockResolvedValue({ Id: other });
  await expect(read(lifetime(), false, name, image)).rejects.toMatchObject({ status: 409 });
  const changed = read(); await done(2);
  expect((await changed).scanId).not.toBe((await tagged).scanId);
  inspect.mockRejectedValueOnce(new CommandError(404, 'Resource not found'));
  await expect(read()).rejects.toMatchObject({ status: 404 });
  inspect.mockResolvedValue({ Id: image });
  const restored = read(); await done(3);
  expect((await restored).scanId).not.toBe((await changed).scanId);
});
test('image replacement during a scan rejects a result for the superseded row', async () => {
  const old = expect(read()).rejects.toMatchObject({status:409});
  await tick(); inspect.mockResolvedValue({ Id: other }); await done(); await old;
});
test('partial coverage finishes successfully and the next request runs discovery again', async () => {
  const first = read(); await tick();
  children[0].resolve(payload(image, false));
  const initial = await first;
  const second = read(); await done(1);
  expect((await second).scanId).not.toBe(initial.scanId);
});

test('completion before disconnect removes its listener and keeps the result', async () => {
  const a = lifetime();
  const req = read(a); await done(); await req; close(a);
  expect(children[0].owner.destroyed).toBe(false);
  expect(await read()).toEqual(await req);
});
test('capacity is bounded while Docker identity checks are pending and resets after disconnect', async () => {
  const held = Promise.withResolvers(); inspect.mockReturnValue(held.promise);
  const clients = Array.from({length:256}, lifetime);
  const pending = Promise.allSettled(clients.map(r => read(r)));
  await expect(read()).rejects.toMatchObject({status:503});
  for (const r of clients) close(r);
  held.resolve({ Id: image });
  expect((await pending).every(r => r.reason.status === 499)).toBe(true);
  const retry = read(); await done(); await retry;
});

test('an older caller with delayed inspection retains its own deadline when joining a newer scan', async () => {
  jest.useFakeTimers({doNotFake:['setImmediate']});
  try {
    const held = Promise.withResolvers(); inspect.mockReturnValueOnce(held.promise);
    const first = expect(read()).rejects.toMatchObject({status:504});
    jest.advanceTimersByTime(3000);
    const second = read(); await tick(); held.resolve({ Id: image }); await tick();
    jest.advanceTimersByTime(15 * 60000 - 3000);
    await first; expect(children[0].owner.destroyed).toBe(false);
    await done(); await second;
  } finally { jest.useRealTimers(); }
});

test('shutdown is repeatable and releases every shared child and caller', async () => {
  // A stopped server is terminal. Isolate this instance so test ordering stays randomizable.
  await jest.isolateModulesAsync(async () => {
    const { scanImage: start, stopScans: stop } = require('../../../backend/controllers/osv/scan');
    require('../../../backend/controllers/docker/engine').inspect.mockResolvedValue({Id:image});
    const held = Promise.withResolvers();
    let child;
    require('../../../backend/controllers/osv/job').withInventory.mockImplementation(owner => {
      child = owner; return held.promise;
    });
    const pending = Promise.allSettled([start(name, 'now', image, false, lifetime()), start(name, 'now', image, false, lifetime())]);
    await tick();
    const draining = Promise.all([stop(), stop()]);
    expect(child.destroyed).toBe(true);
    expect((await pending).every(r => r.reason.status === 503)).toBe(true);
    held.resolve(payload());
    await draining;
    await expect(start(name, 'now', image, false, lifetime())).rejects.toMatchObject({status:503});
  });
});
afterAll(() => stopScans());
