import { inventoryRead, type Section } from './inventory';
import type { NetworkAndContainer } from '../../../types';
import { NetworkService } from '../models/docker/NetworkService';

interface NetworkState {
  requestId?: string;
  status?: 'ready' | 'unavailable';
  networkContainerList: NetworkAndContainer[];
}
export const initialState: NetworkState = {
  networkContainerList: [],
};

export function networkActions(section: Section<NetworkState>) {
  return {
    fetchNetworkAndContainer: inventoryRead(section, 'requestId', signal => NetworkService.getAllContainersOnAllNetworks(signal),
      (state, requestId) => ({ ...state, requestId }),
      (_state, networkContainerList): NetworkState => ({ networkContainerList, status: 'ready' }),
      (state, aborted): NetworkState => ({ networkContainerList: state.networkContainerList,
        status: aborted ? state.status : 'unavailable' })),
  };
}
