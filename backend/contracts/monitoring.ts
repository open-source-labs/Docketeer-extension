import { isRecord } from './record';

export const historyMetrics = {
  cpu: ['Container CPU', '% of one CPU'],
  memory: ['Memory usage', 'bytes'],
  working: ['Memory working set', 'bytes'],
  pids: ['Tasks', 'tasks'],
  rx: ['Network received', 'bytes/s'],
  tx: ['Network transmitted', 'bytes/s'],
  rd: ['Block reads', 'bytes/s'],
  wr: ['Block writes', 'bytes/s'],
  rss: ['Resident anonymous memory', 'bytes'],
  memoryLimit: ['Engine-reported memory limit', 'bytes'],
  swapBytes: ['Container swap usage', 'bytes'],
} as const;
export type HistoryMetric = keyof typeof historyMetrics;
export type MetricValues = Record<HistoryMetric, number | null>;
export interface Observation {
  id: string;
  name: string;
  started: string;
  segment: string;
  time: number;
  elapsed: number;
  health?: 'healthy' | 'unhealthy' | 'starting' | 'none' | 'unknown';
  values: MetricValues;
}
export const isHistoryMetric = (metric: unknown): metric is HistoryMetric =>
  typeof metric === 'string' && Object.prototype.hasOwnProperty.call(historyMetrics, metric);
export interface HistoryPoint {t: number; segment: number; v: number | null; n: number}
export function isPoint(row: unknown): row is HistoryPoint {
  return isRecord(row) && typeof row.t === 'number' && Number.isSafeInteger(row.t) && typeof row.segment === 'number' &&
    typeof row.n === 'number' && (row.v === null || (typeof row.v === 'number' && Number.isFinite(row.v)));
}
