import type { ContainerPS } from '../../../types';
import { PayloadAction, createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { ContainerService } from '../models/docker/ContainerService';


type InventoryStatus = 'ready' | 'unavailable';

interface ContainerState {
  runningList: ContainerPS[];
  stoppedList: ContainerPS[];
  runningRequest?: string;
  stoppedRequest?: string;
  runningStatus?: InventoryStatus;
  stoppedStatus?: InventoryStatus;
}

const initialState: ContainerState = {
  runningList: [],
  stoppedList: [],
};

/**
 * @abstract Fetches containers and updates reducer
 */
export const fetchRunningContainers = createAsyncThunk(
  'containers/fetchRunningContainers',
  (_, { signal }) => ContainerService.getRunningContainers(signal)
)

export const fetchStoppedContainers = createAsyncThunk(
  'containers/fetchStoppedContainers',
  (_, { signal }) => ContainerService.getStoppedContainers(signal)
)

export const containerSlice = createSlice({
  name: 'containers',
  initialState,
  reducers: { 
    removeContainer: (state, action: PayloadAction<string>) => {
      delete state.stoppedRequest;
      state.stoppedList = state.stoppedList.filter((container) => container.ID !== action.payload);
    },
  },
  extraReducers(builder) {
    builder
      .addCase(fetchRunningContainers.pending, (state, action) => {
        state.runningRequest = action.meta.requestId;
      })
      .addCase(fetchRunningContainers.fulfilled, (state, action) => {
        if (state.runningRequest !== action.meta.requestId) return;
        state.runningList = action.payload;
        delete state.runningRequest;
        state.runningStatus = 'ready';
      })
      .addCase(fetchRunningContainers.rejected, (state, action) => {
        if (state.runningRequest !== action.meta.requestId) return;
        delete state.runningRequest;
        if (!action.meta.aborted) state.runningStatus = 'unavailable';
      })
      .addCase(fetchStoppedContainers.pending, (state, action) => {
        state.stoppedRequest = action.meta.requestId;
      })
      .addCase(fetchStoppedContainers.fulfilled, (state, action) => {
        if (state.stoppedRequest !== action.meta.requestId) return;
        state.stoppedList = action.payload;
        delete state.stoppedRequest;
        state.stoppedStatus = 'ready';
      })
      .addCase(fetchStoppedContainers.rejected, (state, action) => {
        if (state.stoppedRequest !== action.meta.requestId) return;
        delete state.stoppedRequest;
        if (!action.meta.aborted) state.stoppedStatus = 'unavailable';
      });
  },

}
);

export const {
  removeContainer,
} = containerSlice.actions;

export default containerSlice.reducer;
