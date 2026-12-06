import { group, type Route } from '../../http';
import { commandInput, containerList, logTime, offset, containerSelector, inventorySize } from '../../commandInput';
import { engineRequest } from '../../controllers/docker/engine';
import { containerIdentities, inspectResource, listContainers } from '../../controllers/docker/inventory';
import { getAllLogs } from '../../controllers/docker/containerLogs';
import { readWritableLayer } from '../../controllers/docker/writableLayer';
import statsRouter from './statsRouter';

export default [
  ...group('/stats', statsRouter),
  { method: 'GET', path: '/identities', guard: commandInput(), handler: async (_req, res) => res.json(await containerIdentities(res)) },
  { method: 'GET', path: '/:id/writable-layer', guard: commandInput({ params: { id: value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) } }), handler: async (req, res) => res.json(await readWritableLayer(res, req.params.id!)) },
  { method: 'GET', path: '/:id/inspect', guard: commandInput({ params: { id: containerSelector } }), handler: inspectResource('container') },
  { method: 'GET', path: '/running', guard: commandInput({ query: { size: inventorySize } }), handler: async (req, res) =>
    res.json(await listContainers(res, 'running', req.query.size !== '0')) },
  { method: 'GET', path: '/stopped', guard: commandInput({ query: { size: inventorySize } }), handler: async (req, res) =>
    res.json(await listContainers(res, 'stopped', req.query.size !== '0')) },
  { method: 'GET', path: '/logs', guard: commandInput({ query: { containerNames: containerList, start: logTime, stop: logTime, offset } }), handler: getAllLogs },
  { method: 'POST', path: '/start', guard: commandInput({ body: { id: containerSelector } }), handler: async (req, res) => {
    await engineRequest(res, 'POST', '/containers/' + encodeURIComponent(String(req.body.id).replace(/^\//, '')) + '/start', [204, 304]);
    res.sendStatus(201);
  } },
  { method: 'POST', path: '/stop', guard: commandInput({ body: { id: containerSelector } }), handler: async (req, res) => {
    await engineRequest(res, 'POST', '/containers/' + encodeURIComponent(String(req.body.id).replace(/^\//, '')) + '/stop', [204, 304]);
    res.sendStatus(203);
  } },
  { method: 'DELETE', path: '/:id', guard: commandInput({ params: { id: containerSelector } }), handler: async (req, res) => {
    await engineRequest(res, 'DELETE', '/containers/' + encodeURIComponent(req.params.id!.replace(/^\//, '')), [204]);
    res.sendStatus(204);
  } }
] satisfies Route[];
