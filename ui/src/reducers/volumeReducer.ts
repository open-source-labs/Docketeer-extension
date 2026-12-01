import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { ContainerPS, VolumeType } from '../../../types';
import { VolumeService } from '../models/docker/VolumeService';

interface VolumeState {
  inventory: (VolumeType & { containers: ContainerPS[] })[];
  inventoryRequest?: string;
}

const initialState: VolumeState = { inventory: [] };

export const fetchAllContainersOnVolumes = createAsyncThunk(
  'volumes/setContainersOnVolumes',
  async (_, { signal }) => {
    const volumes = await VolumeService.getAllVolumes(signal);
    return Promise.all(volumes.map(async volume => ({
      ...volume,
      containers: await VolumeService.getContainersOnVolume(volume.Name, signal),
    })));
  },
);

const volumeSlice = createSlice({
  name: 'volumes',
  initialState,
  reducers: {
    removeVolume(state, { payload }: PayloadAction<string>) {
      const index = state.inventory.findIndex(volume => volume.Name === payload);
      if (index === -1) return;
      state.inventory.splice(index, 1);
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
      })
      .addCase(fetchAllContainersOnVolumes.rejected, (state, action) => {
        if (state.inventoryRequest === action.meta.requestId) delete state.inventoryRequest;
      });
  },
});

export const { removeVolume } = volumeSlice.actions;
export default volumeSlice.reducer;
