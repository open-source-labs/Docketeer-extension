import { acknowledged, resourceSegment, ddClientRequest, desktopService } from '../ddClientRequest';
import type { ImageType, ScanObject } from '../../../../types';
import { inventory, isImage } from '../../../../backend/contracts/dockerInventory';
import { isRecord } from '../../../../backend/contracts/record';
import { validCounts, isScanResult } from '../../../../backend/contracts/scan';

export function imageScanTarget(scanName: string | undefined, id: string) {
  return scanName && !scanName.includes('<none>') ? scanName : id;
}

// The chart needs per-image counts and an explicit coverage decision for each saved batch.
export interface HistoryScan {
  id: string;
  timeStamp: string;
  comparable: boolean;
  failedImages?: {name:string;reason?:string}[];
  imagesList: { ScanName: string; coverage?: string; Vulnerabilities: ScanObject }[];
}

export const ImageService = {
  async getImages(signal?: AbortSignal) {
    return inventory(await ddClientRequest('/api/docker/image', 'GET', {}, {}, signal), isImage);
  },

  async runImage(id: string, containerName: string, ports?: { host: number; container: number }) {
    // A tag can move or trigger a registry pull after the user selects a local image.
    if (!/^sha256:[a-f0-9]{64}$/.test(id)) throw new Error('Invalid local image ID. Refresh the image list.');
    await ddClientRequest('/api/docker/image/run', 'POST', { imageName: id, containerName, detached: true, ...(ports && { ports }) });
  },

  removeImage(id: string) {
    return acknowledged(() => ddClientRequest('/api/docker/image/' + resourceSegment(id), 'DELETE'));
  },

  async scan(scanName: string, timeStamp: string, rescan: boolean, signal: AbortSignal, imageId: string) {
    signal.throwIfAborted();
    const path = rescan ? '/api/docker/image/rescan' : '/api/docker/image/scan';
    const sdk = desktopService();
    const token = sdk?.request ? crypto.randomUUID() : undefined;
    let cancel: (() => void) | undefined;
    try {
      // Fetch can close its connection. The Desktop SDK needs a second request to do that.
      const cancelled = token && sdk ? new Promise<never>((_, reject) => {
        cancel = () => {
          reject(signal.reason);
          void Promise.resolve().then(() => sdk.request({ method: 'POST', url: '/api/docker/image/scan/cancel',
            data: { token }, headers: {} })).catch(() => {});
        };
        signal.addEventListener('abort', cancel, { once: true });
      }) : undefined;
      const pending = ddClientRequest(path, 'POST', { scanName, timeStamp, imageId, disclosure: 'osv-package-metadata',
        ...(token && { token }) }, {}, signal);
      const result = await (cancelled ? Promise.race([pending, cancelled]) : pending);
      signal.throwIfAborted();
      if (!isScanResult(result)) throw new Error('Invalid scan result');
      return result;
    } finally {
      if (cancel) signal.removeEventListener('abort', cancel);
    }
  },

  async saveScan(imagesList: ImageType[], timeStamp: string, signal: AbortSignal, failureReason?: (image:ImageType)=>string|undefined) {
    const failedImages = imagesList.filter(image => !image.Vulnerabilities).map(image => ({ ID:image.ID, ScanName:image.ScanName, reason:failureReason?.(image) || undefined }));
    const records = imagesList.filter(image => image.Vulnerabilities).map(({ID, ScanName, scanId, provenance, Vulnerabilities, Everything}) => ({
      ID, ScanName, scanId, provenance, Vulnerabilities, findings: Object.values(Everything ?? {}).flat(),
    }));
    const result = await ddClientRequest('/api/docker/image/savescan', 'POST',
      { imagesList: records, timeStamp, ...(failedImages.length ? { failedImages } : {}) }, {}, signal);
    if (!isRecord(result) || typeof result.saved !== 'boolean') throw new Error('Invalid scan save response');
    return { saved: result.saved };
  },

  async getHistory(signal: AbortSignal, before?: string) {
    const url = '/api/docker/image/history/osv/summary' + (before ? '?before=' + encodeURIComponent(before) : '');
    const page = await ddClientRequest(url, 'GET', {}, {}, signal);
    if (!isRecord(page) || !Array.isArray(page.records) ||
        (page.next !== null && typeof page.next !== 'string')) throw new Error('Invalid scan history');
    const records: HistoryScan[] = page.records.map((row: unknown) => {
      if (!isRecord(row) || typeof row._id !== 'string' || typeof row.timeStamp !== 'string' ||
          typeof row.comparable !== 'boolean' || !Array.isArray(row.imagesList)) throw new Error('Invalid history entry');
      const imagesList = row.imagesList.map((image: unknown) => {
        if (!isRecord(image) || typeof image.ID !== 'string' || !image.ID ||
            (image.ScanName != null && typeof image.ScanName !== 'string') ||
            !validCounts(image.Vulnerabilities)) throw new Error('Invalid history image');
        return { coverage: typeof image.coverage === 'string' ? image.coverage : undefined, ScanName: imageScanTarget(image.ScanName ?? undefined, image.ID), Vulnerabilities: image.Vulnerabilities };
      });
      if (row.failedImages != null && !Array.isArray(row.failedImages)) throw new Error('Invalid failed images');
      const failedImages = (row.failedImages ?? []).map((image: unknown) => {
        if (!isRecord(image) || typeof image.ID !== 'string') throw new Error('Invalid failed image');
        return {name:imageScanTarget(typeof image.ScanName === 'string' ? image.ScanName : undefined, image.ID), reason:typeof image.reason === 'string' ? image.reason : undefined};
      });
      return { id: 'record:' + row._id, timeStamp: row.timeStamp, imagesList, failedImages, comparable: row.comparable };
    });
    return { records, next: page.next };
  },
};
