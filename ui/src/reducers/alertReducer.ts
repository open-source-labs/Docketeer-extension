import { createSlice, nanoid, type PayloadAction } from '@reduxjs/toolkit';

type NoticeType = 'info' | 'success' | 'warning' | 'error';

interface Notice {
  id: string;
  text: string;
  type: NoticeType;
  expiresAt: number | null;
}

const initialState: { notice: Notice | null } = { notice: null };

const alerts = createSlice({
  name: 'alerts',
  initialState,
  reducers: {
    createAlert: {
      prepare(text: string, seconds: number, type: NoticeType) {
        return { payload: { id: nanoid(), text, type, expiresAt: seconds ? Date.now() + seconds * 1000 : null } };
      },
      reducer(state, { payload }: PayloadAction<Notice>) {
        state.notice = payload;
      },
    },
    dismissNotice(state, { payload }: PayloadAction<string>) {
      if (state.notice?.id === payload) state.notice = null;
    },
  },
});

export const { createAlert, dismissNotice } = alerts.actions;
export default alerts.reducer;
