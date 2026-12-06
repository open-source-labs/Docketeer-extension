import { Router } from 'express';
import { commandInput, containerList, logTime, offset, containerSelector, inventorySize } from '../../commandInput';
import { engineRequest } from '../../controllers/docker/engine';
import { containerIdentities, inspectResource, listContainers } from '../../controllers/docker/inventory';
import { getAllLogs } from '../../controllers/docker/containerLogs';

import { readWritableLayer } from '../../controllers/docker/writableLayer';
import statsRouter from './statsRouter';

const router = Router();
router.use('/stats', statsRouter);

router.get('/identities', commandInput(), async (_req, res) => res.json(await containerIdentities(res)));
router.get<{ id: string }>('/:id/writable-layer', commandInput({ params: { id: value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) } }),
  async (req, res) => res.json(await readWritableLayer(res, req.params.id)));
router.get('/:id/inspect', commandInput({ params: { id: containerSelector } }), inspectResource('container'));
router.get('/running', commandInput({ query: { size: inventorySize } }), async (req, res) =>
  res.json(await listContainers(res, 'running', req.query.size !== '0')));
router.get('/stopped', commandInput({ query: { size: inventorySize } }), async (req, res) =>
  res.json(await listContainers(res, 'stopped', req.query.size !== '0')));
router.get('/logs', commandInput({ query: { containerNames: containerList, start: logTime, stop: logTime, offset } }), getAllLogs);

router.post('/start', commandInput({ body: { id: containerSelector } }), async (req, res) => {
  await engineRequest(res, 'POST', '/containers/' + encodeURIComponent(String(req.body.id).replace(/^\//, '')) + '/start', [204, 304]);
  res.sendStatus(201);
});
router.post('/stop', commandInput({ body: { id: containerSelector } }), async (req, res) => {
  await engineRequest(res, 'POST', '/containers/' + encodeURIComponent(String(req.body.id).replace(/^\//, '')) + '/stop', [204, 304]);
  res.sendStatus(203);
});
router.delete<{ id: string }>('/:id', commandInput({ params: { id: containerSelector } }), async (req, res) => {
  await engineRequest(res, 'DELETE', '/containers/' + encodeURIComponent(req.params.id.replace(/^\//, '')), [204]);
  res.sendStatus(204);
});

export default router;
