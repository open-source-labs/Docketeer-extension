import type { ContainerPS, DockerImage, NetworkAndContainer, NetworkContainerType, VolumeType, VolumeWithContainers } from '../../types';
import { isRecord } from './record';

const identity = (value: unknown) => typeof value === 'string' && value.length > 0;
const optionalStrings = (row: Record<string, unknown>, fields: readonly string[]) =>
  fields.every(field => row[field] === undefined || typeof row[field] === 'string');

// Running inventory returns structured memberships, labels and ports. The other lists use display strings.
export function isContainer(row: unknown): row is ContainerPS {
  return isRecord(row) && identity(row.ID) && identity(row.Names) &&
    (row.statsId === undefined || (typeof row.statsId === 'string' && /^[a-f0-9]{64}$/.test(row.statsId) && row.statsId.startsWith(String(row.ID)))) &&
    optionalStrings(row, ['Command', 'CreatedAt', 'Image', 'ImageID', 'LocalVolumes', 'Mounts', 'RunningFor', 'Size', 'State', 'Status']) &&
    ['Networks', 'Labels', 'Ports'].every(key => {
      const value = row[key];
      return value === undefined || typeof value === 'string' || (Array.isArray(value) && value.every(item => typeof item === 'string'));
    });
}

export function isImage(row: unknown): row is DockerImage {
  return isRecord(row) && identity(row.ID) && identity(row.Repository) && identity(row.Tag) &&
    optionalStrings(row, ['Containers', 'CreatedAt', 'CreatedSince', 'Digest', 'SharedSize', 'ScanName', 'Size', 'UniqueSize']) &&
    // Inventory starts a new scan generation. Only scan/save responses can supply its state.
    ['scanId', 'provenance', 'Everything', 'Top3Obj', 'Vulnerabilities'].every(key => !(key in row));
}

export function isVolume(row: unknown): row is VolumeType {
  return isRecord(row) && identity(row.Name) &&
    optionalStrings(row, ['Availability', 'Driver', 'Group', 'Labels', 'Links', 'Mountpoint', 'Scope', 'Size', 'Status']);
}

export function isVolumeWithContainers(row: unknown): row is VolumeWithContainers {
  return isVolume(row) && 'containers' in row && Array.isArray(row.containers) &&
    row.containers.every(container => isContainer(container) &&
      typeof container.State === 'string' && typeof container.Status === 'string');
}

// Local Engine and Swarm networks use different full identifier formats.
export function isNetworkId(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[a-f0-9]{64}|[a-z0-9]{25})$/.test(value);
}

export function isNetworkMember(row: unknown): row is NetworkContainerType {
  return isRecord(row) && identity(row.ID) && identity(row.Name) &&
    optionalStrings(row, ['EndpointID', 'IPv4Address', 'IPv6Address', 'MacAddress']);
}

export function isNetworkMembership(row: unknown): row is NetworkAndContainer {
  return isRecord(row) && identity(row.networkName) && isNetworkId(row.networkId) &&
    Array.isArray(row.containers) && row.containers.every(isNetworkMember);
}

export function inventory<T>(value: unknown, valid: (row: unknown) => row is T): T[] {
  if (!Array.isArray(value) || !value.every(valid)) throw new Error('Invalid inventory result');
  return value;
}
