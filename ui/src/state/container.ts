import { inventoryRead, type Section } from './inventory';
import type { ContainerPS } from '../../../types';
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
export const initialState: ContainerState = {
  runningList: [],
  stoppedList: [],
};

export function containerActions(section: Section<ContainerState>) {
  function read(kind: 'running' | 'stopped', load: typeof ContainerService.getRunningContainers) {
    const request = `${kind}Request` as const;
    const status = `${kind}Status` as const;
    return inventoryRead(section, request, load,
      (state, id) => ({ ...state, [request]: id }),
      (state, rows) => ({ ...state, [request]: undefined, [`${kind}List`]: rows, [status]: 'ready' }),
      (state, aborted) => ({ ...state, [request]: undefined, [status]: aborted ? state[status] : 'unavailable' }));
  }
  return {
    fetchRunningContainers: read('running', signal => ContainerService.getRunningContainers(signal)),
    fetchStoppedContainers: read('stopped', signal => ContainerService.getStoppedContainers(signal)),
    removeContainer(id: string) {
      const state = section.get();
      section.set({ ...state, stoppedRequest: undefined, stoppedList: state.stoppedList.filter(row => row.ID !== id) });
    },
  };
}
