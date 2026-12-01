import type { NetworkAndContainer } from '../../../types';
import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { NetworkService } from '../models/docker/NetworkService';

interface NetworkState {
  requestId?: string;
  networkContainerList: NetworkAndContainer[];
}

const initialState: NetworkState = {
  networkContainerList: [],
};

export const fetchNetworkAndContainer = createAsyncThunk(
  'networks/setNetworkAndContainer',
  (_, { signal }) => NetworkService.getAllContainersOnAllNetworks(signal)
)

const networkSlice = createSlice({
  name: 'networks',
  initialState,
  reducers: {},
  extraReducers(builder) {
    builder
      .addCase(fetchNetworkAndContainer.pending, (state, action) => {
        state.requestId = action.meta.requestId;
      })
      .addCase(fetchNetworkAndContainer.fulfilled, (state, action) => {
        if (state.requestId !== action.meta.requestId) return;
        state.networkContainerList = action.payload;
        delete state.requestId;
      })
      .addCase(fetchNetworkAndContainer.rejected, (state, action) => {
        if (state.requestId === action.meta.requestId) delete state.requestId;
      })
  },
});


export default networkSlice.reducer;
