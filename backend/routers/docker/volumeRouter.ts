import { Router } from 'express';
import { commandInput, inventorySize, resourceName } from '../../commandInput';
import { listContainers, listVolumes, volumeMemberships } from '../../controllers/docker/inventory';
import { engineRequest } from '../../controllers/docker/engine';

const router = Router();
router.get('/', commandInput(), async (_req, res) => res.json(await listVolumes(res)));
router.get('/memberships', commandInput(), async (_req, res) => res.json(await volumeMemberships(res)));
router.get<{ id: string }>('/:id/containers', commandInput({ params: { id: resourceName }, query: { size: inventorySize } }), async (req, res) =>
  res.json(await listContainers(res, { volume: req.params.id }, req.query.size !== '0')));
router.delete<{ id: string }>('/:id', commandInput({ params: { id: resourceName } }), async (req, res) => {
  await engineRequest(res, 'DELETE', '/volumes/' + encodeURIComponent(req.params.id), [204]);
  res.sendStatus(204);
});

export default router;
