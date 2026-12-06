import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { VolumeWithContainers } from '../../../types';
import { VolumeService } from '../models/docker/VolumeService';

interface VolumeState {
  inventory: VolumeWithContainers[];
  inventoryRequest?: string;
  inventoryStatus?: 'ready' | 'unavailable';
}

const initialState: VolumeState = { inventory: [] };

export const fetchAllContainersOnVolumes = createAsyncThunk(
  'volumes/setContainersOnVolumes',
  (_, { signal }) => VolumeService.getVolumeMemberships(signal),
);

export function volumeCanBeRemoved(state: VolumeState, name: string) {
  return state.inventoryStatus === 'ready' && !state.inventoryRequest &&
    state.inventory.some(volume => volume.Name === name && !volume.containers.length);
}

const volumeSlice = createSlice({
  name: 'volumes',
  initialState,
  reducers: {
    removeVolume(state, { payload }: PayloadAction<string>) {
      const index = state.inventory.findIndex(volume => volume.Name === payload);
      if (index !== -1) state.inventory.splice(index, 1);
      delete state.inventoryRequest;
    },
  },
  extraReducers(builder) {
    builder
      .addCase(fetchAllContainersOnVolumes.pending, (state, action) => {
        state.inventoryRequest = action.meta.requestId;
      })
      .addCase(fetchAllContainersOnVolumes.fulfilled, (state, action) => {
        if (state.inventoryRequest !== action.meta.requestId) return;
        delete state.inventoryRequest;
        state.inventory = action.payload;
        state.inventoryStatus = 'ready';
      })
      .addCase(fetchAllContainersOnVolumes.rejected, (state, action) => {
        if (state.inventoryRequest !== action.meta.requestId) return;
        delete state.inventoryRequest;
        if (!action.meta.aborted) state.inventoryStatus = 'unavailable';
      });
  },
});

export const { removeVolume } = volumeSlice.actions;
export default volumeSlice.reducer;
