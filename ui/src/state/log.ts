import type { Section } from './inventory';
import type { LogObject } from '../../../types';

interface LogState {
  containerLogs: Record<'stdout' | 'stderr', LogObject[]>;
  searchWord: string;
}

export const initialState: LogState = {
  containerLogs: {
    stdout: [],
    stderr: [],
  },
  searchWord: ''
};

export function logActions(section: Section<LogState>) {
  return {
    setLogs(containerLogs: LogState['containerLogs']) { section.set({ ...section.get(), containerLogs }); },
    setSearchWord(searchWord: string) { section.set({ ...section.get(), searchWord }); },
  };
}
