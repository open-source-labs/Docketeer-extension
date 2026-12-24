import type { Route } from '../../http';
import { commandInput } from '../../commandInput';
import { readLinuxResources } from '../../services/linuxResources';
import { dataCapacity } from '../../services/dataCapacity';
import { prune } from '../../controllers/docker/prune';
import { packagedTarget } from '../../controllers/docker/packagedTarget';
import { CommandError } from '../../controllers/operation';

export default [
  // The SDK may omit error response bodies. Check guest selection without contacting a daemon.
  { method: 'GET', path: '/target', guard: commandInput(), handler: async (_req, res) => {
    try {
      await packagedTarget(AbortSignal.timeout(2000));
      res.json({ unsupported: false });
    } catch (error) {
      if (!(error instanceof CommandError) || error.status !== 409) throw error;
      res.json({ unsupported: true });
    }
  } },
  { method: 'GET', path: '/resources', guard: commandInput(), handler: async (_req, res) => {
    res.json({ resources: await readLinuxResources(res) });
  } },
  { method: 'GET', path: '/data-capacity', guard: commandInput(), handler: async (_req, res) => {
    await packagedTarget(AbortSignal.timeout(2000));
    res.json({ capacity: await dataCapacity() });
  } },
  { method: 'DELETE', path: '/prune', guard: commandInput(), handler: async (_req, res) => {
    await prune(res, 'system');
    res.sendStatus(204);
  } }
] satisfies Route[];
