import { isRecord } from './record';

const counters = ['memory', 'workingSet', 'limit', 'rx', 'tx', 'readBytes', 'writeBytes', 'pids'] as const;
export type ContainerSample = { id: string; time: string; started: string; cpuPercent: number | null } &
  Record<typeof counters[number], string | null>;

export function isSample(row: unknown): row is ContainerSample {
  return isRecord(row) && typeof row.id === 'string' && /^[a-f0-9]{64}$/.test(row.id) &&
    typeof row.time === 'string' && Number.isFinite(Date.parse(row.time)) &&
    typeof row.started === 'string' && Number.isFinite(Date.parse(row.started)) &&
    (row.cpuPercent === null || (typeof row.cpuPercent === 'number' && Number.isFinite(row.cpuPercent) && row.cpuPercent >= 0)) &&
    counters.every(key => row[key] === null || (typeof row[key] === 'string' && /^\d{1,24}$/.test(row[key])));
}
