import { isRecord } from './record';

export interface LinuxResources {
  cpuCount: number;
  memoryTotal: number;
  memoryAvailable: number | null;
  swapTotal: number | null;
  swapFree: number | null;
  load1: number | null;
  uptimeSeconds: number | null;
}
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
export function isLinuxResources(value: unknown): value is LinuxResources {
  return isRecord(value) && finite(value.cpuCount) && Number.isSafeInteger(value.cpuCount) && value.cpuCount > 0 &&
    finite(value.memoryTotal) && Number.isSafeInteger(value.memoryTotal) && value.memoryTotal > 0 &&
    [value.memoryAvailable, value.swapTotal, value.swapFree, value.load1, value.uptimeSeconds].every(n => n === null || finite(n));
}
