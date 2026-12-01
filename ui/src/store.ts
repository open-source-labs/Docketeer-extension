import { combineReducers, configureStore } from '@reduxjs/toolkit';
import alerts from './reducers/alertReducer';
import confirmations from './reducers/confirmationReducer';
import containers from './reducers/containerReducer';
import images from './reducers/imageReducer';
import logs from './reducers/logReducer';
import volumes from './reducers/volumeReducer';
import networks from './reducers/networkReducer';

const reducer = combineReducers({ containers, images, volumes, logs, alerts, networks, confirmations });
export type RootState = ReturnType<typeof reducer>;

export function createDocketeerStore(preloadedState?: Partial<RootState>) {
  return configureStore({ reducer, preloadedState });
}

const store = createDocketeerStore();
export type AppDispatch = typeof store.dispatch;
export default store;
