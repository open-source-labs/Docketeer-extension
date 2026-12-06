import { inventoryRead, type Section } from './inventory';
import type { VolumeWithContainers } from '../../../types';
import { VolumeService } from '../models/docker/VolumeService';

interface VolumeState {
  inventory: VolumeWithContainers[];
  inventoryRequest?: string;
  inventoryStatus?: 'ready' | 'unavailable';
}
export const initialState: VolumeState = { inventory: [] };

export function volumeCanBeRemoved(state: VolumeState, name: string) {
  return state.inventoryStatus === 'ready' && !state.inventoryRequest &&
    state.inventory.some(volume => volume.Name === name && !volume.containers.length);
}

export function volumeActions(section: Section<VolumeState>) {
  return {
    fetchAllContainersOnVolumes: inventoryRead(section, 'inventoryRequest', signal => VolumeService.getVolumeMemberships(signal),
      (state, inventoryRequest) => ({ ...state, inventoryRequest }),
      (_state, inventory) => ({ inventory, inventoryStatus: 'ready' as const }),
      (state, aborted) => ({ ...state, inventoryRequest: undefined, inventoryStatus: aborted ? state.inventoryStatus : 'unavailable' })),
    removeVolume(name: string) {
      const state = section.get();
      const inventory = state.inventory.filter(row => row.Name !== name);
      if (state.inventoryRequest || inventory.length !== state.inventory.length) section.set({ ...state, inventory, inventoryRequest: undefined });
    },
  };
}
