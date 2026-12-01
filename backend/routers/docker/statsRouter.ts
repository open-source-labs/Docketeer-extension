import { Router, type Response } from 'express';
import { commandInput } from '../../commandInput';
import { readSample } from '../../controllers/docker/containerSample';
import { CommandError } from '../../controllers/operation';

// The SDK cannot abort its guest HTTP request. A random per-read capability lets
// a hidden or unmounted WebView close the corresponding Engine request.
const active = new Map<string, Response>();
const cancelled = new Map<string, number>();
const token = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const ident = (value: unknown) => typeof value === 'string' && /^(?:[a-f0-9]{12}|[a-f0-9]{64})$/.test(value);
const router = Router();

router.post('/', commandInput({ body: { id: ident, token } }), async (req, res) => {
  const key: string = req.body.token;
  if ((cancelled.get(key) ?? 0) > performance.now()) throw new CommandError(409, 'Statistics request cancelled');
  if (active.has(key)) throw new CommandError(409, 'Statistics request already active');
  if (active.size >= 4) throw new CommandError(503, 'Statistics collection busy');
  active.set(key, res);
  try {
    const value = await readSample(res, req.body.id);
    if (!res.destroyed) res.json(value);
  } finally { active.delete(key); }
});

router.post('/cancel', commandInput({ body: { token } }), (req, res) => {
  const key: string = req.body.token;
  const current = active.get(key);
  if (current) current.destroy();
  else {
    const now = performance.now();
    for (const [saved, expiry] of cancelled) if (expiry <= now) cancelled.delete(saved);
    if (cancelled.size >= 256) throw new CommandError(503, 'Statistics cancellation busy');
    cancelled.set(key, now + 6000);
  }
  res.sendStatus(204);
});
export default router;
