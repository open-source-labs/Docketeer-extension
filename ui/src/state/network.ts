import { inventoryRead, type Section } from './inventory';
import type { NetworkAndContainer } from '../../../types';
import { NetworkService } from '../models/docker/NetworkService';

interface NetworkState {
  requestId?: string;
  networkContainerList: NetworkAndContainer[];
}
export const initialState: NetworkState = {
  networkContainerList: [],
};

export function networkActions(section: Section<NetworkState>) {
  return {
    fetchNetworkAndContainer: inventoryRead(section, 'requestId', signal => NetworkService.getAllContainersOnAllNetworks(signal),
      (state, requestId) => ({ ...state, requestId }),
      (_state, networkContainerList) => ({ networkContainerList }),
      state => ({ networkContainerList: state.networkContainerList })),
  };
}
