import { isRecord } from './record';

export const nativeRules = {
  cpu: { label: 'Monitored containers · share of Engine CPU capacity', threshold: 80, unit: '%' },
  memory: { label: 'Linux Engine memory in use', threshold: 90, unit: '%' },
  disk: { label: 'Docketeer data filesystem used', threshold: 85, unit: '%' },
  health: { label: 'Running containers reporting unhealthy', threshold: 0, unit: 'containers' },
} as const;

export type Rule = keyof typeof nativeRules;
export const ruleKeys = Object.keys(nativeRules) as Rule[];
export type AlertReadings = Record<Rule, number | null>;
export interface AlertReport {
  time: number;
  readings: AlertReadings;
  email: boolean;
}
export function isAlertReport(input: unknown): input is AlertReport {
  if (!isRecord(input) || !Number.isSafeInteger(input.time) || typeof input.email !== 'boolean' || !isRecord(input.readings)) return false;
  const readings = input.readings;
  return ruleKeys.every(key => readings[key] === null || (typeof readings[key] === 'number' && Number.isFinite(readings[key])));
}
