import { Router } from 'express';
import { commandInput, resourceName } from '../../commandInput';
import { listContainers, listVolumes } from '../../controllers/docker/inventory';
import { engineRequest } from '../../controllers/docker/engine';

const router = Router();
router.get('/', commandInput(), async (_req, res) => res.json(await listVolumes(res)));
router.get<{ id: string }>('/:id/containers', commandInput({ params: { id: resourceName } }), async (req, res) => {
  res.json(await listContainers(res, 'volume', req.params.id));
});
router.delete<{ id: string }>('/:id', commandInput({ params: { id: resourceName } }), async (req, res) => {
  await engineRequest(res, 'DELETE', '/volumes/' + encodeURIComponent(req.params.id), [204]);
  res.sendStatus(204);
});

export default router;
