import { Router, type Request } from 'express';
import { commandInput, networkName, containerSelector } from '../../commandInput';
import { isRecord } from '../../contracts/record';
import { engineJson, engineRequest } from '../../controllers/docker/engine';
import { CommandError } from '../../controllers/operation';
import { listNetworks, networkMemberships } from '../../controllers/docker/inventory';

import { prune } from '../../controllers/docker/prune';

const router = Router();
router.get('/', commandInput(), async (_req, res) => res.json(await listNetworks(res)));
router.get('/container', commandInput(), async (_req, res) => {
  res.json(await networkMemberships(await listNetworks(res), res));
});
router.delete('/prune', commandInput(), async (_req, res) => {
  await prune(res, 'network');
  res.sendStatus(204);
});
router.post('/', commandInput({ body: { networkName } }), async (req, res) => {
  const row = engineJson(await engineRequest(res, 'POST', '/networks/create', [201], { Name: req.body.networkName }));
  if (!isRecord(row) || typeof row.Id !== 'string' || !/^[0-9a-f]{64}$/.test(row.Id)) {
    throw new CommandError(502, 'Invalid network creation acknowledgement. Check network state before retrying.');
  }
  res.status(201).json({ hash: row.Id + '\n' });
});
router.delete('/removeContainer', commandInput({ query: { networkName, containerName: containerSelector } }),
  async (req: Request<{}, unknown, unknown, { networkName: string; containerName: string }>, res) => {
    await engineRequest(res, 'POST', '/networks/' + encodeURIComponent(req.query.networkName) + '/disconnect', [200], { Container: req.query.containerName });
    res.sendStatus(204);
  });
router.delete<{ id: string }>('/resource/:id', commandInput({ params: { id: networkName } }), async (req, res) => {
  await engineRequest(res, 'DELETE', '/networks/' + encodeURIComponent(req.params.id), [204]);
  res.json({ hash: req.params.id + '\n' });
});
router.post('/container', commandInput({ body: { networkName, containerName: containerSelector } }), async (req, res) => {
  await engineRequest(res, 'POST', '/networks/' + encodeURIComponent(req.body.networkName) + '/connect', [200], { Container: req.body.containerName });
  res.sendStatus(201);
});

export default router;
