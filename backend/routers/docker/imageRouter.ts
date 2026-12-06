import { Router, type RequestHandler, type Response } from 'express';
import { commandInput, historyRecordId, imageReference, imageTag, newContainerName, scanTime } from '../../commandInput';
import type { ScanResult } from '../../contracts/scan';
import { runImage } from '../../controllers/docker/runImage';
import { engineJson, engineRequest } from '../../controllers/docker/engine';
import { isRecord } from '../../contracts/record';
import { CommandError } from '../../controllers/operation';
import { inspectResource, listImages } from '../../controllers/docker/inventory';
import { scanImage } from '../../controllers/osv/scan';
import { saveScan, osvHistory, osvHistoryEntry } from '../../controllers/docker/scanHistory';

const router = Router();
const activeScans = new Map<string, Response>();
const cancelledScans = new Map<string, number>();
const scanToken = (value: unknown) => typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);

router.get('/', commandInput(), async (_req, res) => {
  const images = await listImages(res);
  for (const image of images) {
    image.ScanName = image.Repository + ':' + image.Tag;
  }
  res.json(images);
});

const scanInput = commandInput({ body: { scanName: imageReference, timeStamp: scanTime,
  disclosure: value => value===undefined || value==='osv-package-metadata',
  token: value => value === undefined || scanToken(value),
  imageId: value => value === undefined || (typeof value === 'string' && /^(?:sha256:)?[a-f0-9]{12,64}$/.test(value)) } });
function scan(force: boolean): RequestHandler<{}, ScanResult, { scanName: string; timeStamp: string; imageId?: string; disclosure?:string; token?: string }> {
  return async (req, res) => {
    if (req.body.disclosure!=='osv-package-metadata') throw new CommandError(400,'Confirm package metadata disclosure to Google OSV before scanning.');
    const { scanName, timeStamp, imageId, token } = req.body;
    if (token) {
      if ((cancelledScans.get(token) ?? 0) > performance.now()) throw new CommandError(409, 'Scan request cancelled');
      if (activeScans.has(token)) throw new CommandError(409, 'Scan request already active');
      if (activeScans.size >= 256) throw new CommandError(503, 'Scan capacity unavailable');
      activeScans.set(token, res);
    }
    try {
      const reply = await scanImage(scanName, timeStamp, imageId, force, res);
      if (!res.destroyed) res.json(reply);
    } finally {
      if (token) activeScans.delete(token);
    }
  };
}
router.post('/scan', scanInput, scan(false));
router.post('/rescan', scanInput, scan(true));
router.post('/scan/cancel', commandInput({ body: { token: scanToken } }), (req, res) => {
  const token: string = req.body.token;
  const active = activeScans.get(token);
  const now = performance.now();
  // Cancellation can reach the guest before the corresponding SDK request.
  for (const [key, expiry] of cancelledScans) if (expiry <= now) cancelledScans.delete(key);
  if (cancelledScans.has(token) || cancelledScans.size < 256) cancelledScans.set(token, now + 30_000);
  else if (!active) throw new CommandError(503, 'Scan cancellation busy');
  active?.destroy();
  res.sendStatus(204);
});
router.post('/savescan', saveScan);
router.get('/history/osv',osvHistory(false));
router.get('/history/osv/summary',osvHistory(true));
router.get('/history/osv/:id',commandInput({params:{id:historyRecordId}}),osvHistoryEntry);

router.get('/:id/inspect', commandInput({ params: { id: imageReference } }), inspectResource('image'));
const validPort = (port: unknown) => typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535;
router.post('/run', commandInput({ body: { imageName: imageReference, tag: value => value === undefined || imageTag(value), containerName: newContainerName, ports: value => value === undefined || (isRecord(value) && Object.keys(value).length === 2 && validPort(value.host) && validPort(value.container)), detached: value => value === undefined || typeof value === 'boolean' } }),
  async (req, res) => {
    const { imageName, tag, containerName } = req.body;
    const reference = tag === undefined ? imageName : imageName + ':' + tag;
    if (!imageReference(reference)) return res.status(400).json({ error: 'Invalid image reference' });
    await runImage(res, containerName, reference, req.body.detached === true, req.body.ports);
    return res.sendStatus(201);
  });
router.delete<{ id: string }>('/:id', commandInput({ params: { id: imageReference } }), async (req, res) => {
  const result = engineJson(await engineRequest(res, 'DELETE', '/images/' + encodeURIComponent(req.params.id) + '?force=1', [200]));
  if (!Array.isArray(result) || !result.length || !result.every(row => isRecord(row) &&
      (typeof row.Deleted === 'string' || typeof row.Untagged === 'string'))) {
    throw new CommandError(502, 'Invalid image removal acknowledgement. Check image state before retrying.');
  }
  res.sendStatus(204);
});

export default router;
