jest.unmock('node:fs/promises');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { EventEmitter } = require('node:events');
const { engineRequest, EngineStatusError } = require('../../../backend/controllers/docker/engine');
const { prune } = jest.requireActual('../../../backend/controllers/docker/prune');

let dir, previous;
const reports = { containers: 'ContainersDeleted', networks: 'NetworksDeleted', images: 'ImagesDeleted', build: 'CachesDeleted' };
beforeEach(async () => {
  previous = process.env.DOCKER_CONFIG;
  dir = await fs.mkdtemp(join(tmpdir(), 'dk-prune-'));
  process.env.DOCKER_CONFIG = dir;
  engineRequest.mockReset().mockImplementation((_owner, method, path) => {
    expect(method).toBe('POST');
    return Buffer.from(JSON.stringify({ [reports[path.split('/')[1]]]: null }));
  });
});
afterEach(async () => {
  if (previous === undefined) delete process.env.DOCKER_CONFIG;
  else process.env.DOCKER_CONFIG = previous;
  await fs.rm(dir, { recursive: true });
});

test('system prune carries protective CLI defaults to every stage and excludes volumes', async () => {
  await fs.writeFile(join(dir, 'config.json'), JSON.stringify({ pruneFilters: ['label!=keep', 'until=24h'] }));
  await prune(new EventEmitter(), 'system');
  const paths = engineRequest.mock.calls.map(args => new URL(args[2], 'http://fixture.invalid'));
  expect(paths.map(url => url.pathname)).toEqual(['/containers/prune', '/networks/prune', '/images/prune', '/build/prune']);
  for (const url of paths) {
    const expected = { 'label!': ['keep'], until: ['24h'] };
    if (url.pathname === '/images/prune') expected.dangling = ['true'];
    expect(JSON.parse(url.searchParams.get('filters'))).toEqual(expected);
  }
});

test('invalid configuration prevents all prune stages', async () => {
  await fs.writeFile(join(dir, 'config.json'), '{');
  await expect(prune(new EventEmitter(), 'system')).rejects.toMatchObject({ status: 503 });
  expect(engineRequest).not.toHaveBeenCalled();
});

test.each(['label!keep', '=keep', 'label!=', 'until= '])('a malformed protective filter %j prevents any prune request', async rule => {
  await fs.writeFile(join(dir, 'config.json'), JSON.stringify({ pruneFilters: ['until=24h', rule] }));
  await expect(prune(new EventEmitter(), 'system')).rejects.toMatchObject({ status: 503 });
  expect(engineRequest).not.toHaveBeenCalled();
});

test('an explicitly null prune filter list cannot become an unfiltered prune', async () => {
  await fs.writeFile(join(dir, 'config.json'), JSON.stringify({ pruneFilters: null }));
  await expect(prune(new EventEmitter(), 'system')).rejects.toMatchObject({ status: 503 });
  expect(engineRequest).not.toHaveBeenCalled();
});

test('ambiguous spellings of pruneFilters cannot broaden an operator filter', async () => {
  await fs.writeFile(join(dir, 'config.json'), JSON.stringify({ pruneFilters: ['label=one'], PruneFilters: ['label=two'] }));
  await expect(prune(new EventEmitter(), 'network')).rejects.toMatchObject({ status: 503 });
  expect(engineRequest).not.toHaveBeenCalled();
});

test.each([409, 501])('a partial failure (%i) never replays completed stages or proceeds to images', async status => {
  engineRequest.mockResolvedValueOnce(Buffer.from('{"ContainersDeleted":[]}')).mockRejectedValueOnce(new EngineStatusError(status));
  await expect(prune(new EventEmitter(), 'system')).rejects.toThrow('networks prune could not be confirmed');
  expect(engineRequest.mock.calls.map(args => args[2])).toEqual(['/containers/prune', '/networks/prune']);
});

test('standalone network prune rejects a malformed success and unsupported endpoints', async () => {
  engineRequest.mockResolvedValueOnce(Buffer.from('{}')).mockRejectedValueOnce(new EngineStatusError(501));
  for (let i = 0; i < 2; i++) await expect(prune(new EventEmitter(), 'network')).rejects.toThrow('networks prune could not be confirmed');
  expect(engineRequest.mock.calls.map(args => args[2])).toEqual(['/networks/prune', '/networks/prune']);
});
