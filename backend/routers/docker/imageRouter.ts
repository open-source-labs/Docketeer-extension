import type { Route, Response, Handler } from '../../http';
import { commandInput, historyRecordId, imageReference, imageTag, newContainerName, scanTime } from '../../commandInput';
import { runImage } from '../../controllers/docker/runImage';
import { engineJson, engineRequest } from '../../controllers/docker/engine';
import { isRecord } from '../../contracts/record';
import { CommandError } from '../../controllers/operation';
import { inspectResource, listImages } from '../../controllers/docker/inventory';
import { scanImage } from '../../controllers/osv/scan';
import { saveScan, osvHistory, osvHistoryEntry } from '../../controllers/docker/scanHistory';
const activeScans = new Map<string, Response>();
const cancelledScans = new Map<string, number>();
const scanToken = (value: unknown) => typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const scanInput = commandInput({ body: { scanName: imageReference, timeStamp: scanTime,
  disclosure: value => value===undefined || value==='osv-package-metadata',
  token: value => value === undefined || scanToken(value),
  imageId: value => value === undefined || (typeof value === 'string' && /^(?:sha256:)?[a-f0-9]{12,64}$/.test(value)) } });
function scan(force: boolean): Handler {
  return async (req, res) => {
    if (req.body.disclosure!=='osv-package-metadata') throw new CommandError(400,'Confirm package metadata disclosure to Google OSV before scanning.');
    const { scanName, timeStamp, imageId, token } = req.body as { scanName: string; timeStamp: string; imageId?: string; token?: string };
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
const validPort = (port: unknown) => typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535;

export default [
  { method: 'GET', path: '/', guard: commandInput(), handler: async (_req, res) => {
    const images = await listImages(res);
    for (const image of images) {
      image.ScanName = image.Repository + ':' + image.Tag;
    }
    res.json(images);
  } },
  { method: 'POST', path: '/scan', guard: scanInput, handler: scan(false) },
  { method: 'POST', path: '/rescan', guard: scanInput, handler: scan(true) },
  { method: 'POST', path: '/scan/cancel', guard: commandInput({ body: { token: scanToken } }), handler: (req, res) => {
    const token = String(req.body.token);
    const active = activeScans.get(token);
    const now = performance.now();
    // Cancellation can reach the guest before the corresponding SDK request.
    for (const [key, expiry] of cancelledScans) if (expiry <= now) cancelledScans.delete(key);
    if (cancelledScans.has(token) || cancelledScans.size < 256) cancelledScans.set(token, now + 30_000);
    else if (!active) throw new CommandError(503, 'Scan cancellation busy');
    active?.destroy();
    res.sendStatus(204);
  } },
  { method: 'POST', path: '/savescan', handler: saveScan },
  { method: 'GET', path: '/history/osv', handler: osvHistory(false) },
  { method: 'GET', path: '/history/osv/summary', handler: osvHistory(true) },
  { method: 'GET', path: '/history/osv/:id', guard: commandInput({params:{id:historyRecordId}}), handler: osvHistoryEntry },
  { method: 'GET', path: '/:id/inspect', guard: commandInput({ params: { id: imageReference } }), handler: inspectResource('image') },
  { method: 'POST', path: '/run', guard: commandInput({ body: { imageName: imageReference, tag: value => value === undefined || imageTag(value), containerName: newContainerName, ports: value => value === undefined || (isRecord(value) && Object.keys(value).length === 2 && validPort(value.host) && validPort(value.container)), detached: value => value === undefined || typeof value === 'boolean' } }), handler: async (req, res) => {
      const { imageName, tag, containerName, ports } = req.body as { imageName:string; tag?:string; containerName:string; ports?:{host:number;container:number} };
      const reference = tag === undefined ? imageName : imageName + ':' + tag;
      if (!imageReference(reference)) return res.status(400).json({ error: 'Invalid image reference' });
      await runImage(res, containerName, reference, req.body.detached === true, ports);
      return res.sendStatus(201);
    } },
  { method: 'DELETE', path: '/:id', guard: commandInput({ params: { id: imageReference } }), handler: async (req, res) => {
    const result = engineJson(await engineRequest(res, 'DELETE', '/images/' + encodeURIComponent(req.params.id!) + '?force=1', [200]));
    if (!Array.isArray(result) || !result.length || !result.every(row => isRecord(row) &&
        (typeof row.Deleted === 'string' || typeof row.Untagged === 'string'))) {
      throw new CommandError(502, 'Invalid image removal acknowledgement. Check image state before retrying.');
    }
    res.sendStatus(204);
  } }
] satisfies Route[];
