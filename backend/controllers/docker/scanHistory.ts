import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { isScanData, severityLevels, type ScanObject } from '../../contracts/scan';
import { isOsvProvenance } from '../../contracts/osv';
import { isHistoryPage, scanTime } from '../../commandInput';
import { isRecord } from '../../contracts/record';
import { nativeIndex, nativeRecord, onlineScanSummary, saveNative } from '../../db/history';
import { acknowledgeScanSave } from '../osv/scan';

const revision = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const imageFields = new Set(['ID', 'ScanName', 'scanId', 'provenance', 'Vulnerabilities', 'findings']);
function isScanImage(image: unknown): image is Record<string, unknown> & { scanId: string } {
  if (!isRecord(image) || Object.keys(image).some(key => !imageFields.has(key)) ||
      (image.ScanName !== undefined && typeof image.ScanName !== 'string') ||
      !isOsvProvenance(image.provenance) || image.ID !== image.provenance.image ||
      typeof image.scanId !== 'string' || !revision.test(image.scanId)) return false;
  const data = { scanId: image.scanId, everything: image.findings, vulnerabilites: image.Vulnerabilities,
    timeStamp: '', provenance: image.provenance };
  if (!isScanData(data) || (!image.provenance.queried && data.everything.length)) return false;
  const counts: ScanObject = {};
  for (const finding of data.everything) counts[finding.Severity] = (counts[finding.Severity] ?? 0) + 1;
  return severityLevels.every(level => (data.vulnerabilites[level] ?? 0) === (counts[level] ?? 0));
}

export const saveScan: RequestHandler = async (req, res) => {
  const body: unknown = req.body;
  if (!isRecord(body) || Object.keys(body).some(key => !['timeStamp', 'imagesList', 'failedImages'].includes(key)) ||
      !scanTime(body.timeStamp) || !Array.isArray(body.imagesList) ||
      (body.failedImages !== undefined && (!Array.isArray(body.failedImages) ||
        !body.failedImages.every(image => isRecord(image) && typeof image.ID === 'string' && image.ID.length > 0 &&
          (image.ScanName === undefined || typeof image.ScanName === 'string') &&
          (image.reason === undefined || (typeof image.reason === 'string' && image.reason.length <= 400)) &&
          Object.keys(image).every(key => key === 'ID' || key === 'ScanName' || key === 'reason')))) ||
      !body.imagesList.length || !body.imagesList.every(isScanImage)) {
    res.status(400).json({ error: 'Invalid scan record' });
    return;
  }
  const id = randomUUID();
  const payload = { kind: 'vulnerability.osv.v1', timeStamp: body.timeStamp, imagesList: body.imagesList,
    failedImages: body.failedImages };
  try {
    await saveNative('vulnerability.osv.v1', id, Date.now(), payload);
  } catch {
    res.status(503).json({ error: 'Scan write could not be confirmed' });
    return;
  }
  if (!payload.failedImages?.length) acknowledgeScanSave(payload.imagesList);
  res.json({ id, saved: true });
};

export function osvHistory(summary: boolean): RequestHandler {
  return async (req,res) => {
    const query=req.query;
    if (!isHistoryPage(query)) {
      res.status(400).json({error:'Invalid online scan cursor'});return;
    }
    try {res.json(summary ? await onlineScanSummary(query.before) : await nativeIndex('vulnerability.osv.v1',query.before));}
    catch {res.status(503).json({error:'Online scan history unavailable'});}
  };
}
export const osvHistoryEntry:RequestHandler=async(req,res)=>{
  try {
    const body=await nativeRecord('vulnerability.osv.v1',String(req.params.id));
    if (body===undefined) {res.status(404).json({error:'Online scan record unavailable'});return;}
    res.type('json').send(body);
  } catch {res.status(503).json({error:'Online scan record unavailable'});}
};
