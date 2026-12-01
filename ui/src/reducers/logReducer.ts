import type { LogObject } from '../../../types';
import { PayloadAction, createSlice } from '@reduxjs/toolkit';

interface LogState {
  containerLogs: Record<'stdout' | 'stderr', LogObject[]>;
  searchWord: string;
}

const initialState: LogState = {
  containerLogs: {
    stdout: [],
    stderr: [],
  },
  searchWord: ''
};


const logSlice = createSlice({
  name: 'logs',
  initialState,
  reducers: {
    setLogs: (state, action: PayloadAction<LogState['containerLogs']>) => {
      state.containerLogs = action.payload;
    },
    setSearchWord: (state, action: PayloadAction<string>) => {
      state.searchWord = action.payload;
    }
  },
});

export const { setLogs, setSearchWord } = logSlice.actions;
export default logSlice.reducer;
