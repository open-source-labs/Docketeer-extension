import type { Route } from '../../http';
import { commandInput, inventorySize, resourceName } from '../../commandInput';
import { listContainers, listVolumes, volumeMemberships } from '../../controllers/docker/inventory';
import { engineRequest } from '../../controllers/docker/engine';

export default [
  { method: 'GET', path: '/', guard: commandInput(), handler: async (_req, res) => res.json(await listVolumes(res)) },
  { method: 'GET', path: '/memberships', guard: commandInput(), handler: async (_req, res) => res.json(await volumeMemberships(res)) },
  { method: 'GET', path: '/:id/containers', guard: commandInput({ params: { id: resourceName }, query: { size: inventorySize } }), handler: async (req, res) =>
    res.json(await listContainers(res, { volume: req.params.id! }, req.query.size !== '0')) },
  { method: 'DELETE', path: '/:id', guard: commandInput({ params: { id: resourceName } }), handler: async (req, res) => {
    await engineRequest(res, 'DELETE', '/volumes/' + encodeURIComponent(req.params.id!), [204]);
    res.sendStatus(204);
  } }
] satisfies Route[];
