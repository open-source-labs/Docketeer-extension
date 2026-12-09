const { container, json } = require('../support/engine-inventory.cjs');
const { engineRequest, inspect } = require('../../../backend/controllers/docker/engine');
jest.mock('../../../backend/controllers/osv/job', () => ({ readInventory: jest.fn() }));
jest.mock('../../../backend/controllers/osv/service', () => ({ queryInventory: jest.fn() }));
const { readInventory } = require('../../../backend/controllers/osv/job');
const { queryInventory } = require('../../../backend/controllers/osv/service');
const { nativeIndex, onlineScanSummary, saveNative } = require('../../../backend/db/history');
const id = 'sha256:' + 'a'.repeat(64);
function scanner(findings, identity = id) {
  inspect.mockResolvedValue({ Id: identity });
  readInventory.mockImplementation(async (_owner, image) => ({ inventory:{packages:['fixture'],unsupported:0,extractionWarnings:false},
    platform:'linux/amd64',archiveIdentity:image,discoveredAt:Date.now(),stages:{exportMs:12,discoveryMs:8,cached:false} }));
  queryInventory.mockResolvedValue({everything:findings,queried:1,skipped:0});
}
const { serve } = require('../support/route-server.cjs');

const { createApp } = require('../../../backend/app');
const request = serve(createApp);

test('scan summary routes preserve their response and distinguish an unavailable database', async () => {
  const path = '/api/docker/image/history/osv/summary';
  const page = { records: [], next: null };
  for (const suffix of ['', '/']) {
    onlineScanSummary.mockResolvedValueOnce(page);
    const result = await request('GET', path + suffix + '?before=100%2Frow');
    expect(result.status).toBe(200);
    expect(JSON.parse(result.text)).toEqual(page);
  }
  expect(onlineScanSummary.mock.calls).toEqual([['100/row'], ['100/row']]);
  expect((await request('GET', path + '?before=x')).status).toBe(400);
  expect((await request('GET', path + '?extra=1')).status).toBe(400);
  expect(onlineScanSummary).toHaveBeenCalledTimes(2);
  onlineScanSummary.mockRejectedValueOnce(new Error('private fixture detail'));
  const unavailable = await request('GET', path);
  expect(unavailable.status).toBe(503);
  expect(JSON.parse(unavailable.text)).toEqual({ error: 'Online scan history unavailable' });
  expect(nativeIndex).not.toHaveBeenCalled();
});

test('image run waits for the requested foreground operation', async () => {
  const { runImage } = require('../../../backend/controllers/docker/runImage');
  runImage.mockResolvedValueOnce();
  const response = await request('POST', '/api/docker/image/run', { imageName: 'web', tag: 'stable', containerName: 'worker' });
  expect(response.status).toBe(201);
  expect(runImage.mock.calls).toEqual([[expect.anything(), 'worker', 'web:stable', false, undefined]]);
});

test.each([
  ['POST', 'container/start', { id: 'worker' }, '/containers/worker/start', [204, 304], 201],
  ['POST', 'container/stop', { id: '/worker' }, '/containers/worker/stop', [204, 304], 203],
  ['DELETE', 'container/worker', undefined, '/containers/worker', [204], 204],
  ['DELETE', 'volume/scratch', undefined, '/volumes/scratch', [204], 204],
])('%s %s waits for the selected Engine operation', async (method, path, body, target, accepted, status) => {
  engineRequest.mockResolvedValueOnce(Buffer.alloc(0));
  expect((await request(method, '/api/docker/' + path, body)).status).toBe(status);
  expect(engineRequest.mock.calls).toEqual([[expect.anything(), method, target, accepted]]);
});

test('forced image removal requires completed untag or delete records', async () => {
  engineRequest.mockResolvedValueOnce(Buffer.from('[{"Untagged":"web:v1"},{"Deleted":"sha256:fixture"}]'))
    .mockResolvedValueOnce(Buffer.from('[{}]'));
  for (const status of [204, 502]) expect((await request('DELETE', '/api/docker/image/web')).status).toBe(status);
  expect(engineRequest.mock.calls).toEqual(Array(2).fill([expect.anything(), 'DELETE', '/images/web?force=1', [200]]));
});

test.each([
  ['container', 'web_1.2', '/inspect'],
  ['image', 'registry.example:5000/team/web:Build-2', '/inspect'],
  ['image', 'history', '/inspect'],
])('inspection resolves just the selected %s %s', async (kind, id, suffix) => {
  const record = { Id: 'fixture', Labels: { owner: 'local' } };
  inspect.mockResolvedValueOnce(record);
  const response = await request('GET', '/api/docker/' + kind + '/' + encodeURIComponent(id) + suffix);
  expect(response.status).toBe(200);
  expect(JSON.parse(response.text)).toEqual(record);
  expect(inspect.mock.calls).toEqual([[expect.anything(), kind, id]]);
});

test.each([
  ['container/stopped', '/containers/json?size=1&filters=' + encodeURIComponent(JSON.stringify({ status: ['exited'] })), []],
  ['volume', '/volumes', { Volumes: null, Warnings: [] }],
  ['volume/project_data.2/containers', '/containers/json?size=1&all=1&filters=' + encodeURIComponent(JSON.stringify({ volume: ['project_data.2'] })), []],
])('an empty %s inventory remains a successful empty list', async (path, target, response) => {
  engineRequest.mockResolvedValueOnce(json(response));
  const result = await request('GET', '/api/docker/' + path);
  expect(result.status).toBe(200);
  expect(JSON.parse(result.text)).toEqual([]);
  expect(engineRequest.mock.calls).toEqual([[expect.anything(), 'GET', target, [200], ...(path === 'volume' ? [] : [undefined, 56])]]);
});

test('running inventory preserves daemon container identities', async () => {
  engineRequest.mockResolvedValueOnce(json([container(), container('b', 'web')]));
  const result = await request('GET', '/api/docker/container/running');
  expect(result.status).toBe(200);
  expect(JSON.parse(result.text).map(row => [row.ID, row.Names])).toEqual([['a'.repeat(12), 'api'], ['b'.repeat(12), 'web']]);
  expect(engineRequest.mock.calls).toEqual([[expect.anything(), 'GET', '/containers/json?size=1', [200], undefined, 56]]);
});

test('a failed volume removal reaches the HTTP error handler', async () => {
  engineRequest.mockRejectedValueOnce(new Error('volume in use'));
  const result = await request('DELETE', '/api/docker/volume/busy');
  expect(result.status).toBe(500);
  expect(JSON.parse(result.text)).toBe('internal server error');
  expect(engineRequest.mock.calls).toEqual([[expect.anything(), 'DELETE', '/volumes/busy', [204]]]);
});

test('container sizes distinguish explicit zero, missing and unavailable writable layers', async () => {
  const sizes = [{ SizeRw: 0 }, {}, { SizeRw: -1, SizeRootFs: 2000 }, { SizeRw: 42, SizeRootFs: 2000 }];
  engineRequest.mockResolvedValueOnce(json(sizes.map(fields => ({ ...container(), ...fields }))));
  const result = await request('GET', '/api/docker/container/running');
  expect(result.status).toBe(200);
  expect(JSON.parse(result.text).map(row => row.Size)).toEqual(['0B', 'N/A', 'N/A (virtual 2kB)', '42B (virtual 2kB)']);
});

test.each([
  ['container/running', '/containers/json'],
  ['container/stopped', '/containers/json?filters=' + encodeURIComponent(JSON.stringify({ status: ['exited'] }))],
  ['volume/project_data/containers', '/containers/json?all=1&filters=' + encodeURIComponent(JSON.stringify({ volume: ['project_data'] }))],
])('%s can skip size calculation without changing the container fields used by the UI', async (path, enginePath) => {
  engineRequest.mockResolvedValueOnce(json([{ ...container(), SizeRw: 'ignored', SizeRootFs: 'ignored' }]));
  const response = await request('GET', '/api/docker/' + path + '?size=0');
  expect(response.status).toBe(200);
  const [row] = JSON.parse(response.text);
  expect(row).toMatchObject({ ID: 'a'.repeat(12), Names: 'api', Networks: path === 'container/running' ? [] : '' });
  expect(row).not.toHaveProperty('Size');
  expect(engineRequest.mock.calls).toEqual([[expect.anything(), 'GET', enginePath, [200], undefined, 56]]);
});

test.each(['size=2', 'size=0&size=0'])('an invalid size option is rejected before contacting Docker (%s)', async query => {
  expect((await request('GET', '/api/docker/container/running?' + query)).status).toBe(400);
  expect(engineRequest).not.toHaveBeenCalled();
});

const volume = Name => ({ Name, Driver: 'local', Scope: 'local', Mountpoint: '/var/lib/docker/volumes/' + Name });
const namedVolume = Name => ({ Type: 'volume', Name, Driver: 'local' });

test('the volume inventory joins exact volume names across all container states using two Engine reads', async () => {
  engineRequest.mockResolvedValueOnce(json({ Volumes: ['data', 'cache', 'bind-only', 'image-only'].map(volume) }))
    .mockResolvedValueOnce(json([
      { ...container(), Mounts: [namedVolume('data'), namedVolume('data'), namedVolume('cache')] },
      { ...container('b', 'worker'), State: 'exited', Status: 'Exited (0)', Mounts: [namedVolume('data')] },
      { ...container('c', 'new'), State: 'created', Status: 'Created', Mounts: [namedVolume('cache')] },
      { ...container('d'), Mounts: [
        { Type: 'bind', Name: 'bind-only', Source: 'data', Destination: '/data' },
        { Type: 'image', Name: 'image-only', Source: 'cache' },
        namedVolume('DATA'),
      ] },
      container('e'),
    ]));
  const response = await request('GET', '/api/docker/volume/memberships');
  expect(response.status).toBe(200);
  const rows = JSON.parse(response.text);
  expect(rows.map(({ Name, containers }) => [Name, containers.map(({ ID, Names, State, Status }) => [ID, Names, State, Status])])).toEqual([
    ['data', [['a'.repeat(64), 'api', 'running', 'Up 2 seconds'], ['b'.repeat(64), 'worker', 'exited', 'Exited (0)']]],
    ['cache', [['a'.repeat(64), 'api', 'running', 'Up 2 seconds'], ['c'.repeat(64), 'new', 'created', 'Created']]],
    ['bind-only', []],
    ['image-only', []],
  ]);
  expect(engineRequest.mock.calls).toEqual([
    [expect.anything(), 'GET', '/volumes', [200]],
    [expect.anything(), 'GET', '/containers/json?all=1', [200], undefined, 56],
  ]);
});

test.each([
  ['absent', undefined], ['null', null], ['an object', {}], ['an invalid entry', [null]],
  ['unknown type', [{ Type: 'mystery', Name: 'data' }]], ['absent type', [{ Name: 'data' }]],
  ['absent name', [{ Type: 'volume', Source: 'data' }]], ['empty name', [namedVolume('')]],
])('volume membership fails closed when mount metadata is %s', async (_label, Mounts) => {
  engineRequest.mockResolvedValueOnce(json({ Volumes: [volume('data')] }))
    .mockResolvedValueOnce(json([{ ...container(), Mounts }]));
  const response = await request('GET', '/api/docker/volume/memberships');
  expect(response.status).toBe(502);
  expect(JSON.parse(response.text)).toBe('Invalid inventory result');
  expect(engineRequest).toHaveBeenCalledTimes(2);
});

test('malformed Engine inventory cannot become an empty successful result', async () => {
  engineRequest.mockResolvedValueOnce(json({ Warnings: ['fixture'] }));
  const response = await request('GET', '/api/docker/volume');
  expect(response.status).toBe(502);
  expect(JSON.parse(response.text)).toBe('Invalid inventory result');
});

test('missing start ID is rejected before dispatch', async () => {
  expect((await request('POST', '/api/docker/container/start', {})).status).toBe(400);
  expect(engineRequest).not.toHaveBeenCalled();
});

test('unmatched API routes and the retired shell endpoint return 404 without dispatch', async () => {
  expect((await request('POST', '/api/docker/container/bashed', { id: 'worker' })).status).toBe(404);
  expect(engineRequest).not.toHaveBeenCalled();
  const response = await request('GET', '/api/docker/missing');
  expect(response.status).toBe(404);
  expect(JSON.parse(response.text)).toEqual({ error: 'Endpoint does not exist' });
  expect(engineRequest).not.toHaveBeenCalled();
});

test('scan requires consent before inspecting or querying packages, then reuses a confirmed result', async () => {
  scanner([{ Package:'p', Severity:'High' }]);
  const base = { scanName:'consented:v1', timeStamp:'now' };
  expect((await request('POST', '/api/docker/image/scan', base)).status).toBe(400);
  expect(inspect).not.toHaveBeenCalled();
  const input = {...base,disclosure:'osv-package-metadata'};
  const first = await request('POST', '/api/docker/image/scan', input);
  expect(first.status).toBe(200);
  const record = JSON.parse(first.text);
  expect(record).toMatchObject({vulnerabilites:{High:1},provenance:{engine:'osv',image:id,completeness:'queried'}});
  expect(JSON.parse((await request('POST', '/api/docker/image/scan', input)).text)).toEqual(record);
  expect(queryInventory).toHaveBeenCalledTimes(1);
});

test('image inventory supplies full identity and scan names without a cache', async () => {
  engineRequest.mockResolvedValueOnce(json([{ Id: id, RepoTags: ['web:v1', 'web:v2'], RepoDigests: [], Created: 1, Size: 42 }]));
  const response = await request('GET', '/api/docker/image');
  expect(response.status).toBe(200);
  expect(JSON.parse(response.text).map(row => [row.ID, row.ScanName])).toEqual([[id, 'web:v1'], [id, 'web:v2']]);
  expect(readInventory).not.toHaveBeenCalled();
  expect(engineRequest.mock.calls).toEqual([[expect.anything(), 'GET', '/images/json', [200]]]);
});

test('an unverified Docker identity rejects before external queries or discovery', async () => {
  scanner([], 'unverifiable');
  const reply = await request('POST','/api/docker/image/scan',{scanName:'missing:v1',timeStamp:'now',disclosure:'osv-package-metadata'});
  expect(reply.status).toBe(502);
  expect(readInventory).not.toHaveBeenCalled();
});

test('only a confirmed SQLite write marks the submitted revision saved', async () => {
  scanner([]);
  const input = {scanName:'saved:v1',timeStamp:'now',disclosure:'osv-package-metadata'};
  const scan = async path => JSON.parse((await request('POST','/api/docker/image/'+path,input)).text);
  const first=await scan('scan'), second=await scan('rescan');
  const save = result => request('POST','/api/docker/image/savescan',{timeStamp:'now',imagesList:[{
    ID:id,ScanName:input.scanName,scanId:result.scanId,provenance:result.provenance,Vulnerabilities:{},findings:[]}]});
  saveNative.mockResolvedValueOnce().mockRejectedValueOnce(new Error('disk full')).mockResolvedValueOnce();
  expect((await save(first)).status).toBe(200);
  expect((await save(second)).status).toBe(503);
  expect(await scan('scan')).toMatchObject({scanId:second.scanId,saved:false});
  expect((await save(second)).status).toBe(200);
  expect(await scan('scan')).toMatchObject({scanId:second.scanId,saved:true,savedCount:1});
});

test('a JSON inventory row with no container identity is rejected', async () => {
  engineRequest.mockResolvedValueOnce(json([{ Names: ['private-name'] }]));
  const response = await request('GET', '/api/docker/container/running');
  expect(response.status).toBe(502);
  expect(JSON.parse(response.text)).toBe('Invalid inventory result');
});

test('an oversized scan remains successful and the next miss retries OSV', async () => {
  const findings = [{ Package: 'x'.repeat(1024 * 1024), Severity: 'High' }];
  scanner(findings);
  const scan = () => request('POST', '/api/docker/image/scan', { scanName: 'big:v1', timeStamp: 'now', disclosure:'osv-package-metadata' });
  const first = await scan();
  const second = await scan();
  expect([first.status, second.status]).toEqual([200, 200]);
  expect(JSON.parse(first.text)).toMatchObject({ everything: findings, saved: false });
  expect(JSON.parse(second.text).scanId).not.toBe(JSON.parse(first.text).scanId);
});

test.each([
  ['container/running', [{ ...container(), Ports: [{}] }]],
  ['volume', { Volumes: [{ Name: 'data', Driver: [] }] }],
  ['image', [{ RepoTags: ['web:v1'], Id: 'invalid' }]],
  ['network/container', [{ Name: 'demo', Id: 'n1', Driver: false }]],
])('invalid %s list data fails without leaking resource details', async (path, rows) => {
  engineRequest.mockResolvedValueOnce(json(rows));
  const result = await request('GET', '/api/docker/' + path);
  expect(result.status).toBe(502);
  expect(JSON.parse(result.text)).toBe('Invalid inventory result');
  expect(engineRequest).toHaveBeenCalledTimes(1);
});

test('running and stopped lists retain their distinct field formats', async () => {
  const row = { ...container(), Labels: { app: 'api,worker' }, NetworkSettings: { Networks: { 'one,two': {}, three: {} } } };
  engineRequest.mockResolvedValue(json([row]));
  const running = await request('GET', '/api/docker/container/running');
  const stopped = await request('GET', '/api/docker/container/stopped');
  expect(JSON.parse(running.text)[0]).toMatchObject({ ID: row.Id.slice(0, 12), statsId: row.Id, Networks: ['one,two', 'three'], Ports: [], Labels: ['app=api,worker'] });
  expect(JSON.parse(stopped.text)[0]).toMatchObject({ Networks: 'one,two,three', Ports: '', Labels: 'app=api,worker' });
});
