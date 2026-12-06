import type { Section } from './inventory';
type NoticeType = 'info' | 'success' | 'warning' | 'error';

interface Notice {
  id: string;
  text: string;
  type: NoticeType;
  expiresAt: number | null;
}

export const initialState: { notice: Notice | null } = { notice: null };

export function alertActions(section: Section<typeof initialState>) {
  return {
    createAlert(text: string, seconds: number, type: NoticeType) {
      section.set({ notice: { id: crypto.randomUUID(), text, type, expiresAt: seconds ? Date.now() + seconds * 1000 : null } });
    },
    dismissNotice(id: string) {
      if (section.get().notice?.id === id) section.set({ notice: null });
    },
  };
}
