const { inspect } = require('../../../backend/controllers/docker/engine');
const { EventEmitter } = require('node:events');
jest.mock('../../../backend/controllers/osv/job', () => ({ readInventory: jest.fn() }));
jest.mock('../../../backend/controllers/osv/service', () => ({ queryInventory: jest.fn() }));
const { readInventory } = require('../../../backend/controllers/osv/job');
const { queryInventory } = require('../../../backend/controllers/osv/service');
const { CommandError, runOperation } = require('../../../backend/controllers/operation');
const { acknowledgeScanSave, scanImage, stopScans } = require('../../../backend/controllers/osv/scan');
const image = 'sha256:' + 'a'.repeat(64);
const other = 'sha256:' + 'b'.repeat(64);
const lifetime = () => Object.assign(new EventEmitter(), { destroyed: false });
const close = req => { req.destroyed = true; req.emit('close'); };
const payload = (id = image, cache = true) => ({
  inventory: {packages:['fixture'],unsupported:cache ? 0 : 1,extractionWarnings:false},
  platform:'linux/amd64',archiveIdentity:id,discoveredAt:Date.now(),stages:{exportMs:0,discoveryMs:0,cached:false},
});
const matching = {everything:[],queried:1,skipped:0};
const tick = () => new Promise(resolve => setImmediate(resolve));
let name, children;
beforeEach(() => {
  name = expect.getState().currentTestName;
  children = [];
  inspect.mockReset().mockResolvedValue({ Id: image });
  queryInventory.mockResolvedValue(matching);
  readInventory.mockImplementation((owner, id) => {
    const child = Promise.withResolvers();
    children.push({ ...child, owner, id });
    return child.promise;
  });
});
function read(req = lifetime(), force = false, tag = name, id) { return scanImage(tag, 'now', id, force, req); }
async function done(index = 0) { await tick(); children[index].resolve(payload(children[index].id)); }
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
  const alias = name + ':alias';
  const a = read(); const b = scanImage(alias, 'later', image, false, lifetime());
  await done();
  const [first, second] = await Promise.all([a, b]);
  expect(first.scanId).not.toBe(second.scanId);
  expect([first.timeStamp, second.timeStamp]).toEqual(['now', 'later']);
  expect(first.provenance).toEqual(second.provenance);
  expect(children.map(child => child.id)).toEqual([image]);
  expect(queryInventory).toHaveBeenCalledTimes(1);
  acknowledgeScanSave([first]);
  expect(await read()).toMatchObject({scanId:first.scanId,saved:true});
  expect(await read(lifetime(), false, alias)).toMatchObject({scanId:second.scanId,saved:false});
});
test('a forced row starts fresh matching while its ordinary alias keeps its original scan', async () => {
  const superseded = expect(read()).rejects.toMatchObject({status:409});
  const alias = read(lifetime(), false, name + ':alias');
  await tick();
  const forced = read(lifetime(), true);
  await done(1); await superseded;
  expect(children[0].owner.destroyed).toBe(false);
  children[0].resolve(payload());
  expect((await forced).scanId).not.toBe((await alias).scanId);
  expect(queryInventory).toHaveBeenCalledTimes(2);
});
test('disconnecting one alias preserves matching until its last caller closes', async () => {
  const a = lifetime(), b = lifetime();
  const held = Promise.withResolvers();
  queryInventory.mockReturnValueOnce(held.promise);
  const first = expect(read(a)).rejects.toMatchObject({status:499});
  const second = expect(read(b, false, name + ':alias')).rejects.toMatchObject({status:499});
  await done(); await tick();
  const signal = queryInventory.mock.calls[0][1];
  close(a); await first;
  expect(signal.aborted).toBe(false);
  close(b); await second;
  expect(signal.aborted).toBe(true);
  held.resolve(matching); await tick();
});
test('a retagged alias cannot invalidate the independently verified original tag', async () => {
  const alias = name + ':alias';
  const original = read();
  const stale = expect(read(lifetime(), false, alias)).rejects.toMatchObject({status:409});
  await tick();
  inspect.mockImplementation((_owner, _kind, tag) => Promise.resolve({Id:tag === alias ? other : image}));
  await done(); await stale;
  expect((await original).provenance.image).toBe(image);
  expect(children).toHaveLength(1);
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
    jest.advanceTimersByTime(9 * 60_000);
    const second = read(); await tick(); held.resolve({ Id: image }); await tick();
    jest.advanceTimersByTime(6 * 60_000);
    await first; expect(children[0].owner.destroyed).toBe(false);
    await done(); await second;
  } finally { jest.useRealTimers(); }
});

test('queued discovery inherits the original eight-minute scan deadline', async () => {
  jest.useFakeTimers({doNotFake:['setImmediate']});
  try {
    const budget = 8 * 60_000;
    const original = readInventory.getMockImplementation();
    let discovery;
    readInventory.mockImplementation((owner, id) => {
      if (children.length < 2) return original(owner, id);
      return runOperation(owner, budget, false, ({signal}, finish) => { discovery = {signal,finish}; });
    });
    const first = read();
    const second = expect(read(lifetime(), true, name + ':two')).rejects.toMatchObject({status:504});
    const third = expect(read(lifetime(), true, name + ':three')).rejects.toMatchObject({status:504});
    await tick();
    expect(discovery).toBeUndefined();
    jest.advanceTimersByTime(budget - 1000);
    await done(); await first;
    expect(discovery.signal.aborted).toBe(false);
    jest.advanceTimersByTime(1000);
    expect(discovery.signal.aborted).toBe(true);
    discovery.finish(null, payload());
    children[1].resolve(payload());
    await Promise.all([second, third]);
  } finally { jest.useRealTimers(); }
});

test('shutdown is repeatable and releases every shared child and caller', async () => {
  // A stopped server is terminal. Isolate this instance so test ordering stays randomizable.
  await jest.isolateModulesAsync(async () => {
    const { scanImage: start, stopScans: stop } = require('../../../backend/controllers/osv/scan');
    require('../../../backend/controllers/docker/engine').inspect.mockResolvedValue({Id:image});
    const held = Promise.withResolvers();
    let child;
    require('../../../backend/controllers/osv/job').readInventory.mockImplementation(owner => {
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
