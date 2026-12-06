import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ImageType } from '../../../../types';
import { receivedScan } from '../../reducers/imageReducer';
import { useAppDispatch } from '../../reducers/hooks';
import { imageScanTarget, ImageService } from '../../models/docker/ImageService';

export type ScanStatus = 'Waiting' | 'Scanning' | 'Finished' | 'Failed';
export const scanKey = (image: ImageType) => JSON.stringify([image.ID, image.ScanName]);

// Keep the page's requests within the scanner's two worker slots.
const slots = 2;

export function useScanQueue(images: ImageType[]) {
  const [batch, setBatch] = useState<{ order: string[]; failures: Map<string, string>; force: boolean }>({
    order: [], failures: new Map(), force: false,
  });
  const start = useCallback((inventory: ImageType[], priority: string[], force = false) => {
    const order = [...new Set([...priority, ...inventory.map(scanKey)])];
    setBatch({ order, failures: new Map(), force });
  }, []);
  const fail = useCallback((key: string, reason:string) => {
    setBatch(previous => ({ ...previous, failures: new Map(previous.failures).set(key, reason) }));
  }, []);
  const retry = useCallback((keys: string[]) => {
    setBatch(previous => {
      const retried = new Set(keys.filter(key => previous.failures.has(key)));
      if (!retried.size) return previous;
      const failures = new Map(previous.failures);
      for (const key of retried) failures.delete(key);
      return { ...previous, failures, order: [...previous.order.filter(key => !retried.has(key)), ...retried] };
    });
  }, []);

  const progress = useMemo(() => {
    const inventory = new Map(images.map(image => [scanKey(image), image]));
    const active = new Map<string, ImageType>();
    for (const key of batch.order) {
      const image = inventory.get(key);
      if (image && !image.Vulnerabilities && !batch.failures.has(key)) {
        active.set(key, image);
        if (active.size === slots) break;
      }
    }
    const statuses = new Map<string, ScanStatus>();
    const counts = { Waiting: 0, Scanning: 0, Finished: 0, Failed: 0 };
    const failed: string[] = [];
    for (const [key, image] of inventory) {
      let status: ScanStatus = 'Waiting';
      if (image.Vulnerabilities) status = 'Finished';
      else if (active.has(key)) status = 'Scanning';
      else if (batch.failures.has(key)) { status = 'Failed'; failed.push(key); }
      statuses.set(key, status);
      counts[status]++;
    }
    return { active, statuses, counts, failed };
  }, [images, batch]);

  return { ...progress, failures: batch.failures, force: batch.force, started: batch.order.length > 0, start, fail, retry };
}

// Requests belong to the Images page, so changing the visible cards does not stop them.
export function ScanRequest({ image, force, onFailed }: {
  image: ImageType;
  force: boolean;
  onFailed: (key: string, reason: string) => void;
}) {
  const dispatch = useAppDispatch();
  const { ID, ScanName } = image;
  const key = scanKey(image);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void ImageService.scan(imageScanTarget(ScanName, ID), new Date().toLocaleString(), force, signal, ID).then(result => {
      if (!signal.aborted) dispatch(receivedScan({ id: ID, scanName: ScanName, result }));
    }).catch((error: unknown) => {
      if (signal.aborted) return;
      const reason = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message.trim().slice(0, 400) : '';
      onFailed(key, reason);
    });
    return () => controller.abort();
  }, [ID, ScanName, force, dispatch, onFailed, key]);
  return null;
}
