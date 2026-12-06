import { inventory, isContainer, isVolume, isVolumeWithContainers } from '../../../../backend/contracts/dockerInventory';
import { acknowledged, resourceSegment, ddClientRequest } from '../ddClientRequest';

export const VolumeService = {
  async getAllVolumes(signal?: AbortSignal) {
    return inventory(await ddClientRequest('/api/docker/volume', 'GET', {}, {}, signal), isVolume);
  },

  async getVolumeMemberships(signal?: AbortSignal) {
    const response = await ddClientRequest('/api/docker/volume/memberships', 'GET', {}, {}, signal);
    return inventory(response, isVolumeWithContainers);
  },

  async getContainersOnVolume(volumeName: string, signal?: AbortSignal) {
    const path = '/api/docker/volume/' + resourceSegment(volumeName) + '/containers?size=0';
    return inventory(await ddClientRequest(path, 'GET', {}, {}, signal), isContainer);
  },

  removeVolume(id: string) {
    return acknowledged(() => ddClientRequest('/api/docker/volume/' + resourceSegment(id), 'DELETE'));
  },
};
