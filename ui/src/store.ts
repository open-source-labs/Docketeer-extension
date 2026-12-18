import { createStore, type StoreApi } from 'zustand/vanilla';
import { containerActions, initialState as containers } from './state/container';
import { imageActions, initialState as images } from './state/image';
import { volumeActions, initialState as volumes } from './state/volume';
import { logActions, initialState as logs } from './state/log';
import { alertActions, initialState as alerts } from './state/alert';
import { networkActions, initialState as networks } from './state/network';
import { confirmationActions, initialState as confirmations } from './state/confirmation';

const initialState = { containers, images, volumes, logs, alerts, networks, confirmations };
export type RootState = typeof initialState;

function section<K extends keyof RootState>(store: StoreApi<RootState>, key: K) {
  return {
    get: () => store.getState()[key],
    set: (next: RootState[K]) => store.setState(state => ({ ...state, [key]: next }), true),
  };
}

function createResourceActions(store: StoreApi<RootState>) {
  return {
    ...containerActions(section(store, 'containers')),
    ...imageActions(section(store, 'images')),
    ...volumeActions(section(store, 'volumes')),
    ...logActions(section(store, 'logs')),
    ...alertActions(section(store, 'alerts')),
    ...networkActions(section(store, 'networks')),
  };
}
export type ResourceActions = ReturnType<typeof createResourceActions>;

export function createDocketeerStore(preloadedState?: Partial<RootState>) {
  const store = createStore<RootState>(() => ({ ...initialState, ...preloadedState }));
  const actions = createResourceActions(store);
  const decisions = confirmationActions(section(store, 'confirmations'), actions, store.getState);
  return Object.assign(store, { actions: { ...actions, ...decisions } });
}
export default createDocketeerStore();
