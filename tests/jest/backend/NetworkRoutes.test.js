const { network, json } = require('../support/engine-inventory.cjs');
const { prune } = require('../../../backend/controllers/docker/prune');
const { engineRequest } = require('../../../backend/controllers/docker/engine');
jest.mock('@docker/extension-api-client', () => ({ createDockerDesktopClient: jest.fn() }), { virtual: true });
const { createApp } = require('../../../backend/app');
const { serve } = require('../support/route-server.cjs');
const request = serve(createApp);

test('list excludes host and none and verifies the selected networks by identity', async () => {
  const a = network('a', 'demo'), b = { ...network('b', 'empty'), Id: 's'.repeat(25), Scope: 'swarm' };
  engineRequest.mockResolvedValueOnce(json([{ Name: 'host' }, { Name: 'none' }, a, b]))
    .mockResolvedValueOnce(json({ ...a, Containers: { c1: { Name: 'web', IPv4Address: '10.0.0.2/24' } } }))
    .mockResolvedValueOnce(json({ ...b, Containers: null }));
  const result = await request('GET', '/api/docker/network/container');
  expect(result.status).toBe(200);
  expect(JSON.parse(result.text)).toEqual([{ networkId: a.Id, networkName: 'demo', containers: [{ ID: 'c1', Name: 'web', IPv4Address: '10.0.0.2/24' }] }, { networkId: b.Id, networkName: 'empty', containers: [] }]);
  expect(engineRequest.mock.calls.map(args => args[2])).toEqual(['/networks', '/networks/' + a.Id, '/networks/' + b.Id]);
});

const createdId = 'a'.repeat(64);
test.each([
  ['POST', '', { networkName: 'demo' }, 'POST', '/networks/create', [201], { Name: 'demo' }, 201, createdId],
  ['DELETE', '/resource/demo', undefined, 'DELETE', '/networks/demo', [204], undefined, 200, 'demo'],
  ['POST', '/container', { networkName: 'demo', containerName: 'web' }, 'POST', '/networks/demo/connect', [200], { Container: 'web' }, 201, undefined],
  ['DELETE', '/removeContainer?networkName=demo&containerName=web', undefined, 'POST', '/networks/demo/disconnect', [200], { Container: 'web' }, 204, undefined],
])('%s network%s reports the daemon acknowledgement', async (method, path, body, verb, target, allowed, payload, status, hash) => {
  engineRequest.mockResolvedValueOnce(Buffer.from(JSON.stringify({ Id: createdId })))
    .mockRejectedValueOnce(new Error('private fixture error'));
  const url = '/api/docker/network' + path;
  const success = await request(method, url, body);
  expect(success.status).toBe(status);
  if (hash) expect(JSON.parse(success.text)).toEqual({ hash: hash + '\n' });
  const failure = await request(method, url, body);
  expect(failure.status).toBe(500);
  expect(JSON.parse(failure.text)).toBe('internal server error');
  const args = [expect.anything(), verb, target, allowed];
  if (payload) args.push(payload);
  expect(engineRequest.mock.calls).toEqual([args, args]);
});

test('network prune requires the network-only scope', async () => {
  prune.mockResolvedValueOnce();
  expect((await request('DELETE', '/api/docker/network/prune')).status).toBe(204);
  expect(prune.mock.calls).toEqual([[expect.anything(), 'network']]);
});
const { NetworkService } = require('../../../ui/src/models/docker/NetworkService');
const { createDockerDesktopClient } = require('@docker/extension-api-client');

test('the network client can disconnect a container through the mounted server route', async () => {
  const service = { request: async ({ method, url, data }) => {
    const response = await request(method, url, data);
    if (response.status >= 400) throw new Error(`HTTP ${response.status}`);
  } };
  createDockerDesktopClient.mockReturnValue({ extension: { vm: { service } } });
  engineRequest.mockResolvedValueOnce(Buffer.alloc(0));
  await expect(NetworkService.disconnectContainerFromNetwork('demo', 'api')).resolves.toBe(true);
  expect(engineRequest.mock.calls).toEqual([[expect.anything(), 'POST', '/networks/demo/disconnect', [200], { Container: 'api' }]]);
});

test.each(['prune', 'équipe QA.2'])('single-network removal targets only %s', async name => {
  createDockerDesktopClient.mockReturnValue({ extension: { vm: { service: {
    request: async ({ method, url, data }) => {
      const response = await request(method, url, data);
      if (response.status !== 200) throw new Error('Removal failed');
    },
  } } } });
  engineRequest.mockResolvedValueOnce(Buffer.alloc(0));
  await expect(NetworkService.deleteNetwork(name)).resolves.toBe(true);
  expect(engineRequest.mock.calls).toEqual([[expect.anything(), 'DELETE', '/networks/' + encodeURIComponent(name), [204]]]);
});

test.each([{}, { Id: 'other', Containers: {} }, { Containers: [] }, { Containers: 'bad' }])(
  'incomplete or malformed membership fails the snapshot', async wrong => {
    const row = network('a', 'demo');
    engineRequest.mockResolvedValueOnce(json([row])).mockResolvedValueOnce(json({ ...row, ...wrong }));
    expect((await request('GET', '/api/docker/network/container')).status).toBe(502);
  });
