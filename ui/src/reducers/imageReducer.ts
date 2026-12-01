import {
  PayloadAction,
  createSlice,
  createAsyncThunk,
} from "@reduxjs/toolkit";
import type { ImageType, ScanFinding } from '../../../types';
import { ImageService } from '../models/docker/ImageService';
import { severityGroups, type ScanResult } from "../../../backend/contracts/scan";


interface ImageState {
  inventoryRequest?: string;
  savedBatch?: string;
  imagesList: ImageType[];
  timeStamp: string;
  isSaved: boolean;
  loaded?: boolean;
}

const initialState: ImageState = {
	imagesList: [],
  timeStamp: '',
  isSaved: false,
  loaded: false,
};


export const fetchImages = createAsyncThunk(
  "images/fetchImages",
  (_reason: 'prune' | void, { signal }) => ImageService.getImages(signal)
);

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

export const imageSlice = createSlice({
	name: 'images',
	initialState,
	reducers: {
    receivedScan(state, { payload }: PayloadAction<{ id: string; scanName?: string; result: ScanResult }>) {
      const image = state.imagesList.find(item => item.ID === payload.id && item.ScanName === payload.scanName);
      if (!image) return;
      const { everything, vulnerabilites, timeStamp, saved } = payload.result;
      const groups: NonNullable<ImageType['Everything']> = { critical: [], high: [], medium: [], low: [], negligible: [], unknown: [] };
      for (const [level, key] of severityGroups) {
        groups[key] = everything.filter(row => row.Severity === level);
      }
      const first = state.imagesList.every(item => !item.Vulnerabilities);
      state.isSaved = saved && (payload.result.savedCount ?? 1) === state.imagesList.length &&
        (first || (state.isSaved && state.savedBatch === payload.result.savedBatch));
      state.savedBatch = payload.result.savedBatch;
      image.scanId = payload.result.scanId;
      image.provenance = payload.result.provenance;
      image.Vulnerabilities = vulnerabilites;
      image.Everything = groups;
      image.Top3Obj = Object.fromEntries(Object.entries(groups).map(([level, rows]) => [level, topPackages(rows)]));
      state.timeStamp = timeStamp;
    },
		deleteImage(state, action: PayloadAction<string>) {
      const remaining = state.imagesList.filter(image => image.ID !== action.payload);
      if (remaining.length === state.imagesList.length) return;
      state.imagesList = remaining;
      state.isSaved = false;
      delete state.inventoryRequest;
		},
		resetImageProperties(state) {
			state.imagesList = state.imagesList.map((image) => ({
				...image,
        scanId: undefined,
        provenance: undefined,
				Vulnerabilities: undefined,
				Top3Obj: undefined,
				Everything: undefined,
      }));

      state.isSaved = false;
		},
    markSaved(state) { state.isSaved = true; },
	},
	extraReducers(builder) {
		builder.addCase(fetchImages.pending, (state, action) => {
      state.inventoryRequest = action.meta.requestId;
    }).addCase(fetchImages.fulfilled, (state, action) => {
      if (state.inventoryRequest !== action.meta.requestId) return;
      delete state.inventoryRequest;
      state.loaded = true;
      if (action.meta.arg === 'prune') {
        // A prune is not a rescan. Keep results for the same Docker image and tag, including
        // scans completed while the inventory read was in flight.
        const previous = new Map(state.imagesList.map(image => [taggedImageKey(image), image]));
        const sameLength = previous.size === state.imagesList.length && previous.size === action.payload.length;
        state.imagesList = action.payload.map(row => {
          const key = taggedImageKey(row);
          const image = previous.get(key);
          previous.delete(key);
          if (!image?.Vulnerabilities) return row;
          const { scanId, provenance, Vulnerabilities, Everything, Top3Obj } = image;
          return { ...row, scanId, provenance, Vulnerabilities, Everything, Top3Obj };
        });
        if (sameLength && !previous.size) return;
      } else {
        state.imagesList = action.payload;
      }
      state.isSaved = false;
      delete state.savedBatch;
    }).addCase(fetchImages.rejected, (state, action) => {
      if (state.inventoryRequest === action.meta.requestId) delete state.inventoryRequest;
		});
	},
});

export const { receivedScan, deleteImage, resetImageProperties, markSaved } = imageSlice.actions;
export default imageSlice.reducer;
