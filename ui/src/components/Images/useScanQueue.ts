import { useCallback, useState } from 'react';
import type { ImageType } from '../../../../types';

export type ScanStatus = 'Waiting' | 'Scanning' | 'Finished' | 'Failed';
export const scanKey = (image: ImageType) => JSON.stringify([image.ID, image.ScanName]);

// Keep the page's requests within the scanner's two worker slots.
const slots = 2;

export function useScanQueue(images: ImageType[], allowed: boolean) {
  const [queue, setQueue] = useState(new Map<string, 'queued' | {reason:string}>());
  const enqueue = useCallback((key: string) => {
    setQueue(previous => previous.has(key) ? previous : new Map(previous).set(key, 'queued'));
  }, []);
  const fail = useCallback((key: string, reason:string) => {
    setQueue(previous => new Map(previous).set(key, {reason}));
  }, []);
  const retry = (key: string) => setQueue(previous => {
    const next = new Map(previous);
    next.delete(key);
    return next.set(key, 'queued');
  });

  const pending = new Set(images.filter(image => !image.Vulnerabilities).map(scanKey));
  const active = new Set<string>();
  if (allowed) {
    for (const [key, state] of queue) {
      if (pending.has(key) && state === 'queued') active.add(key);
      if (active.size === slots) break;
    }
  }
  const statuses = new Map<string, ScanStatus>();
  const counts = { Waiting: 0, Scanning: 0, Finished: 0, Failed: 0 };
  for (const image of images) {
    const key = scanKey(image);
    let status: ScanStatus = 'Waiting';
    if (image.Vulnerabilities) status = 'Finished';
    else if (active.has(key)) status = 'Scanning';
    else if (typeof queue.get(key) === 'object') status = 'Failed';
    statuses.set(key, status);
    counts[status]++;
  }
  const failureReason = (image: ImageType) => {
    const entry = queue.get(scanKey(image));
    return typeof entry === 'object' ? entry.reason : undefined;
  };
  return { failureReason, statuses, counts, enqueue, fail, retry, clear: () => setQueue(new Map()) };
}
