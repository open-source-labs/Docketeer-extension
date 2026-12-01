import { Router } from 'express';
import { commandInput } from '../../commandInput';

import { readLinuxResources } from '../../services/linuxResources';
import { dataCapacity } from '../../services/dataCapacity';
import { prune } from '../../controllers/docker/prune';
import { packagedTarget } from '../../controllers/docker/packagedTarget';
import { CommandError } from '../../controllers/operation';

const router = Router();
// Desktop SDK ServiceError guarantees a status code but may omit the response
// body. This diagnostic checks guest selection without contacting any daemon.
router.get('/target', commandInput(), async (_req, res) => {
  try {
    await packagedTarget(AbortSignal.timeout(2000));
    res.json({ unsupported: false });
  } catch (error) {
    if (!(error instanceof CommandError) || error.status !== 409) throw error;
    res.json({ unsupported: true });
  }
});
router.get('/resources', commandInput(), async (_req, res) => {
  res.json({ resources: await readLinuxResources(res) });
});
router.get('/data-capacity', commandInput(), async (_req, res) => {
  await packagedTarget(AbortSignal.timeout(2000));
  res.json({ capacity: await dataCapacity() });
});
router.delete('/prune', commandInput(), async (_req, res) => {
  await prune(res, 'system');
  res.sendStatus(204);
});

export default router;
