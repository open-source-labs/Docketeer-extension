import { inventory, isNetworkMembership } from '../../../../backend/contracts/dockerInventory';
import { acknowledged, resourceSegment, ddClientRequest } from '../ddClientRequest';

export const NetworkService = {
  createNetwork(networkName: string) {
    return acknowledged(() => ddClientRequest('/api/docker/network', 'POST', { networkName }));
  },

  async getAllContainersOnAllNetworks(signal?: AbortSignal) {
    return inventory(await ddClientRequest('/api/docker/network/container', 'GET', {}, {}, signal), isNetworkMembership);
  },

  connectContainerToNetwork(networkName: string, containerName: string) {
    return acknowledged(() => ddClientRequest('/api/docker/network/container', 'POST', { networkName, containerName }));
  },

  disconnectContainerFromNetwork(networkName: string, containerName: string) {
    const query = new URLSearchParams({ networkName, containerName });
    return acknowledged(() => ddClientRequest('/api/docker/network/removeContainer?' + query, 'DELETE'));
  },

  pruneNetwork() {
    return acknowledged(() => ddClientRequest('/api/docker/network/prune', 'DELETE'));
  },

  deleteNetwork(idOrName: string) {
    return acknowledged(() => ddClientRequest('/api/docker/network/resource/' + resourceSegment(idOrName), 'DELETE'));
  },
};

export const SystemService = {
  pruneSystem() {
    return acknowledged(() => ddClientRequest('/api/docker/system/prune', 'DELETE'));
  },
};
