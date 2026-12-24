import { inventory, isContainer } from '../../../../backend/contracts/dockerInventory';
import { isRecord } from '../../../../backend/contracts/record';
import { isSample } from '../../../../backend/contracts/containerSample';
import { acknowledged, resourceSegment, ddClientRequest, desktopService } from '../ddClientRequest';
import type { LogObject } from '../../../../types';

export const ContainerService = {
  async sample(id: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const url = '/api/docker/container/stats';
    const token = crypto.randomUUID();
    const sdk = desktopService();
    const cancel = () => { if (sdk) void sdk.request({ method: 'POST', url: url + '/cancel', data: { token }, headers: {} }).catch(() => {}); };
    if (sdk) signal.addEventListener('abort', cancel, { once: true });
    try {
      const data = await ddClientRequest(url, 'POST', { id, token }, {}, signal);
      signal.throwIfAborted();
      if (data === null) return null;
      if (!isSample(data) || !data.id.startsWith(id)) throw new Error('Invalid container statistics');
      return data;
    } finally { signal.removeEventListener('abort', cancel); }
  },

  async getRunningContainers(signal?: AbortSignal) {
    return inventory(await ddClientRequest('/api/docker/container/running?size=0', 'GET', {}, {}, signal), isContainer);
  },

  async getStoppedContainers(signal?: AbortSignal) {
    return inventory(await ddClientRequest('/api/docker/container/stopped?size=0', 'GET', {}, {}, signal), isContainer);
  },

  removeContainer(id: string) {
    return acknowledged(() => ddClientRequest('/api/docker/container/' + resourceSegment(id), 'DELETE'));
  },

  runContainer(id: string) {
    return acknowledged(() => ddClientRequest('/api/docker/container/start', 'POST', { id }));
  },

  stopContainer(id: string) {
    return acknowledged(() => ddClientRequest('/api/docker/container/stop', 'POST', { id }));
  },

  async getLogs(containerList: string[], start: string | null, stop: string | null, signal?: AbortSignal) {
    const query = new URLSearchParams({ containerNames: containerList.join(',') });
    if (start) query.set('start', new Date(start).toISOString());
    if (stop) query.set('stop', new Date(stop).toISOString());
    const logs = await ddClientRequest('/api/docker/container/logs?' + query, 'GET', {}, {}, signal);
    const valid = (stream: unknown): stream is LogObject[] => Array.isArray(stream) &&
      stream.every(row => isRecord(row) && typeof row.containerName === 'string' &&
        typeof row.logMsg === 'string' && typeof row.timeStamp === 'string');
    if (!isRecord(logs) || !valid(logs.stdout) || !valid(logs.stderr)) throw new Error('Invalid log response');
    return { stdout: logs.stdout, stderr: logs.stderr };
  },
};
