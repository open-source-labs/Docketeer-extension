import type { ContainerSample } from '../../../../backend/contracts/containerSample';

export interface ContainerStats {
  BlockIO?: string;
  CPUPerc?: string;
  Container?: string;
  ID?: string;
  MemPerc?: string;
  MemUsage?: string;
  Name?: string;
  NetIO?: string;
  PIDs?: string;
}

export const containerMetrics = [
  { key: 'CPUPerc', label: 'CPU %' },
  { key: 'MemUsage', label: 'Memory usage' },
  { key: 'MemPerc', label: 'Memory %' },
  { key: 'NetIO', label: 'Network I/O' },
  { key: 'BlockIO', label: 'Block I/O' },
  { key: 'PIDs', label: 'PID' },
] as const satisfies ReadonlyArray<{ key: keyof ContainerStats; label: string }>;

export type ContainerMetricKey = typeof containerMetrics[number]['key'];

export function formatBytes(raw: string | null, binary: boolean) {
  if (raw === null) return 'Unavailable';
  const units = binary ? ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB'] : ['B', 'kB', 'MB', 'GB', 'TB', 'PB', 'EB'];
  const scale = binary ? 1024 : 1000;
  let value = Number(raw), index = 0;
  while (value >= scale && index < units.length - 1) { value /= scale; index++; }
  return Number(value.toPrecision(4)) + String(units[index]);
}

export function formatMetrics(sample: ContainerSample): ContainerStats {
  const { workingSet, limit, cpuPercent } = sample;
  const memoryPercent = workingSet !== null && limit !== null && Number(limit) > 0 ? 100 * Number(workingSet) / Number(limit) : null;
  return { ID: sample.id, CPUPerc: cpuPercent === null ? 'Unavailable' : cpuPercent.toFixed(2) + '%',
    MemUsage: formatBytes(workingSet, true) + ' / ' + formatBytes(limit, true),
    MemPerc: memoryPercent === null ? 'Unavailable' : memoryPercent.toFixed(2) + '%',
    NetIO: formatBytes(sample.rx, false) + ' / ' + formatBytes(sample.tx, false),
    BlockIO: formatBytes(sample.readBytes, false) + ' / ' + formatBytes(sample.writeBytes, false), PIDs: sample.pids ?? 'Unavailable' };
}
