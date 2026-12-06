import type { Route } from '../../http';
import { commandInput, networkName, containerSelector } from '../../commandInput';
import { isRecord } from '../../contracts/record';
import { engineJson, engineRequest } from '../../controllers/docker/engine';
import { CommandError } from '../../controllers/operation';
import { listNetworks, networkMemberships } from '../../controllers/docker/inventory';
import { prune } from '../../controllers/docker/prune';

export default [
  { method: 'GET', path: '/', guard: commandInput(), handler: async (_req, res) => res.json(await listNetworks(res)) },
  { method: 'GET', path: '/container', guard: commandInput(), handler: async (_req, res) => {
    res.json(await networkMemberships(await listNetworks(res), res));
  } },
  { method: 'DELETE', path: '/prune', guard: commandInput(), handler: async (_req, res) => {
    await prune(res, 'network');
    res.sendStatus(204);
  } },
  { method: 'POST', path: '/', guard: commandInput({ body: { networkName } }), handler: async (req, res) => {
    const row = engineJson(await engineRequest(res, 'POST', '/networks/create', [201], { Name: req.body.networkName }));
    if (!isRecord(row) || typeof row.Id !== 'string' || !/^[0-9a-f]{64}$/.test(row.Id)) {
      throw new CommandError(502, 'Invalid network creation acknowledgement. Check network state before retrying.');
    }
    res.status(201).json({ hash: row.Id + '\n' });
  } },
  { method: 'DELETE', path: '/removeContainer', guard: commandInput({ query: { networkName, containerName: containerSelector } }), handler: async (req, res) => {
      await engineRequest(res, 'POST', '/networks/' + encodeURIComponent(String(req.query.networkName)) + '/disconnect', [200], { Container: req.query.containerName });
      res.sendStatus(204);
    } },
  { method: 'DELETE', path: '/resource/:id', guard: commandInput({ params: { id: networkName } }), handler: async (req, res) => {
    await engineRequest(res, 'DELETE', '/networks/' + encodeURIComponent(req.params.id!), [204]);
    res.json({ hash: req.params.id + '\n' });
  } },
  { method: 'POST', path: '/container', guard: commandInput({ body: { networkName, containerName: containerSelector } }), handler: async (req, res) => {
    await engineRequest(res, 'POST', '/networks/' + encodeURIComponent(String(req.body.networkName)) + '/connect', [200], { Container: req.body.containerName });
    res.sendStatus(201);
  } }
] satisfies Route[];
