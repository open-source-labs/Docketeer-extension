import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import store, { type RootState } from '../store';

export const StoreContext = createContext(store);
export const useAppStore = () => useContext(StoreContext);
export const useActions = () => useAppStore().actions;
export function useAppSelector<T>(select: (state: RootState) => T) {
  return useStore(useAppStore(), select);
}
