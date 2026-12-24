import type { DataCapacity } from '../contracts/dataCapacity';
import type { LinuxResources } from '../contracts/engineResources';
import type { Observation } from '../contracts/monitoring';
import { nativeRules, ruleKeys, type AlertReadings, type AlertReport, type Rule } from '../contracts/nativeAlerts';
import { deliver } from './alertDelivery';

const empty: AlertReadings = {cpu: null, memory: null, disk: null, health: null};
let latest: AlertReport | undefined;
const nextDelivery = new Map<Rule, number>();

// Publish measurements to the local UI independently of optional external delivery.
export function alertReport() {
  if (!latest) return null;
  const age = Date.now() - latest.time;
  return age >= 0 && age <= 90000 ? latest : {...latest, readings: empty};
}

export function nativeReadings(rows: readonly Observation[], complete: boolean, vm: LinuxResources | null, disk: DataCapacity | null): AlertReadings {
  const cpu = complete && vm && rows.every(r => r.values.cpu !== null)
    ? rows.reduce((total, r) => total + (r.values.cpu ?? 0), 0) / vm.cpuCount : null;
  const memory = vm && vm.memoryAvailable !== null ? Math.round((1 - vm.memoryAvailable / vm.memoryTotal) * 1000) / 10 : null;
  const used = disk && Number(disk.total) > 0 ? Math.round(Number(disk.used) / Number(disk.total) * 1000) / 10 : null;
  const health = complete && rows.every(r => r.health !== undefined && r.health !== 'unknown')
    ? rows.filter(r => r.health === 'unhealthy').length : null;
  return { cpu, memory, disk: used, health };
}

export async function evaluateNative(readings: AlertReadings, time: number, signal: AbortSignal) {
  const email = process.env.DOCKETEER_EMAIL_ALERTS === 'true';
  latest = {readings, time, email};
  if (!email) return;
  for (const key of ruleKeys) {
    if (signal.aborted) return;
    const value = readings[key], rule = nativeRules[key];
    if (value === null || !Number.isFinite(value)) continue;
    if (value <= rule.threshold) {
      nextDelivery.delete(key);
    } else if (performance.now() >= (nextDelivery.get(key) ?? 0) &&
        await deliver(rule.label + ' (' + rule.unit + ')', value, rule.threshold, signal) && !signal.aborted) {
      nextDelivery.set(key, performance.now() + 15 * 60000);
    }
  }
}
