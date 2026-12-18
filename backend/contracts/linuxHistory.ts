export const linuxMetrics = {
  cpuBusy: ['Linux CPU busy', '% of Engine capacity'],
  ramUsed: ['Linux memory used (total minus available)', 'bytes'],
  ramAvailable: ['Linux memory available', 'bytes'],
  ramFree: ['Linux free pages', 'bytes'],
  ramCache: ['Linux cached pages', 'bytes'],
  ramBuffers: ['Linux buffer memory', 'bytes'],
  ramOther: ['Linux memory excluding free, cache and buffers', 'bytes'],
  swapUsed: ['Linux swap in use', 'bytes'],
  load: ['Linux one-minute load', 'tasks'],
  readRate: ['Linux device reads', 'bytes/s'],
  writeRate: ['Linux device writes', 'bytes/s'],
  ioBusy: ['Linux device I/O time', 'device seconds/s'],
  netRx: ['Linux network received (excluding loopback)', 'bytes/s'],
  netTx: ['Linux network transmitted (excluding loopback)', 'bytes/s'],
  dataUsed: ['Docketeer data filesystem used', 'bytes'],
} as const;
export type LinuxMetric = keyof typeof linuxMetrics;
export const isLinuxMetric = (key: unknown): key is LinuxMetric =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(linuxMetrics,key);
export type LinuxValues = Record<LinuxMetric, number | null>;
export interface LinuxObservation {
  time:number;
  segment:string;
  elapsed:number;
  values:LinuxValues;
}
