import { inventoryRead, type Section } from './inventory';
import type { ImageType, ScanFinding } from '../../../types';
import { ImageService } from '../models/docker/ImageService';
import { severityGroups, type ScanResult } from '../../../backend/contracts/scan';

interface ImageState {
  inventoryRequest?: string;
  inventoryError?: boolean;
  savedBatch?: string;
  imagesList: ImageType[];
  timeStamp: string;
  isSaved: boolean;
  loaded?: boolean;
}
export const initialState: ImageState = {
  imagesList: [],
  timeStamp: '',
  isSaved: false,
  loaded: false,
};

function topPackages(findings: ScanFinding[]) {
  const counts = new Map<string, number>();
  for (const row of findings) counts.set(row.Package, (counts.get(row.Package) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3);
}

const taggedImageKey = (image: ImageType) => JSON.stringify([image.ID, image.Repository, image.Tag]);

export function sameScanBatch(submitted: ImageType[], current: ImageType[]): boolean {
  if (submitted === current) return true;
  if (submitted.length !== current.length) return false;
  const revisions = new Map(submitted.map(image => [taggedImageKey(image), image]));
  return current.every(image => {
    const key = taggedImageKey(image);
    const prior = revisions.get(key);
    if (!prior?.Vulnerabilities || !image.Vulnerabilities) return false;
    revisions.delete(key);
    return Boolean(prior.scanId) && prior.scanId === image.scanId;
  });
}

export function imageActions(section: Section<ImageState>) {
  return {
    fetchImages: inventoryRead(section, 'inventoryRequest', signal => ImageService.getImages(signal),
      (state, inventoryRequest) => ({ ...state, inventoryRequest, inventoryError: false }),
      (state, rows) => {
        const previous = new Map(state.imagesList.map(image => [taggedImageKey(image), image]));
        const sameLength = previous.size === state.imagesList.length && previous.size === rows.length;
        const imagesList = rows.map(row => {
          const key = taggedImageKey(row);
          const image = previous.get(key);
          previous.delete(key);
          if (!image?.Vulnerabilities) return row;
          const { scanId, provenance, Vulnerabilities, Everything, Top3Obj } = image;
          return { ...row, scanId, provenance, Vulnerabilities, Everything, Top3Obj };
        });
        const same = sameLength && previous.size === 0;
        return { ...state, imagesList, loaded: true, inventoryRequest: undefined,
          isSaved: same && state.isSaved, savedBatch: same ? state.savedBatch : undefined };
      },
      (state, aborted) => ({ ...state, inventoryRequest: undefined, inventoryError: !aborted })),
    receivedScan(payload: { id: string; scanName?: string; result: ScanResult }) {
      const state = section.get();
      const image = state.imagesList.find(item => item.ID === payload.id && item.ScanName === payload.scanName);
      if (!image) return;
      const { everything, vulnerabilites, timeStamp, saved } = payload.result;
      const groups: NonNullable<ImageType['Everything']> = { critical: [], high: [], medium: [], low: [], negligible: [], unknown: [] };
      for (const [level, key] of severityGroups) {
        groups[key] = everything.filter(row => row.Severity === level);
      }
      const first = state.imagesList.every(item => !item.Vulnerabilities);

      const isSaved = saved && (payload.result.savedCount ?? 1) === state.imagesList.length &&
        (first || (state.isSaved && state.savedBatch === payload.result.savedBatch));
      const updated = { ...image, scanId: payload.result.scanId, provenance: payload.result.provenance,
        Vulnerabilities: vulnerabilites, Everything: groups,
        Top3Obj: Object.fromEntries(Object.entries(groups).map(([level, rows]) => [level, topPackages(rows)])) };
      section.set({ ...state, isSaved, timeStamp, savedBatch: payload.result.savedBatch,
        imagesList: state.imagesList.map(row => row === image ? updated : row) });
    },
    deleteImage(id: string) {
      const state = section.get();
      const imagesList = state.imagesList.filter(image => image.ID !== id);
      if (imagesList.length !== state.imagesList.length) section.set({ ...state, imagesList, isSaved: false, inventoryRequest: undefined });
    },
    resetImageProperties() {
      const state = section.get();
      section.set({ ...state, isSaved: false, imagesList: state.imagesList.map(image => ({
        ...image, scanId: undefined, provenance: undefined, Vulnerabilities: undefined, Top3Obj: undefined, Everything: undefined,
      })) });
    },
    markSaved() { section.set({ ...section.get(), isSaved: true }); },
  };
}
