import { Router, type RequestHandler } from 'express';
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

router.get('/', commandInput(), async (_req, res) => {
  const images = await listImages(res);
  for (const image of images) {
    image.ScanName = image.Repository + ':' + image.Tag;
  }
  res.json(images);
});

const scanInput = commandInput({ body: { scanName: imageReference, timeStamp: scanTime,
  disclosure: value => value===undefined || value==='osv-package-metadata',
  imageId: value => value === undefined || (typeof value === 'string' && /^(?:sha256:)?[a-f0-9]{12,64}$/.test(value)) } });
function scan(force: boolean): RequestHandler<{}, ScanResult, { scanName: string; timeStamp: string; imageId?: string; disclosure?:string }> {
  return async (req, res) => {
    if (req.body.disclosure!=='osv-package-metadata') throw new CommandError(400,'Confirm package metadata disclosure to Google OSV before scanning.');
    const { scanName, timeStamp, imageId } = req.body;
    res.json(await scanImage(scanName, timeStamp, imageId, force, res));
  };
}
router.post('/scan', scanInput, scan(false));
router.post('/rescan', scanInput, scan(true));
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
