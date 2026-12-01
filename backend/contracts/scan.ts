import { isOsvProvenance, osvConfig, type OsvProvenance } from './osv';
import { isRecord } from './record';

export const severityGroups = [
  ['Critical', 'critical'], ['High', 'high'], ['Medium', 'medium'],
  ['Low', 'low'], ['Negligible', 'negligible'], ['Unknown', 'unknown'],
] as const;
export const severityLevels = severityGroups.map(([name]) => name);
type Severity = typeof severityLevels[number];
export interface ScanFinding {
  'Package': string;
  Ecosystem?: string;
  'Rating source'?: string;
  'Version Installed'?: string;
  'Description'?: string;
  'Vulnerability ID'?: string;
  'Severity': Severity;
  'Data Source'?: string;
}

export type ScanObject = Partial<Record<Severity, number>>;

const levels: ReadonlySet<string> = new Set(severityLevels);
export const isSeverity = (value: unknown): value is Severity => typeof value === 'string' && levels.has(value);

export function validCounts(value: unknown): value is ScanObject {
  return isRecord(value) && Object.entries(value).every(([key, count]) =>
    isSeverity(key) && typeof count === 'number' && Number.isSafeInteger(count) && count >= 0);
}

export function validFinding(value: unknown): value is ScanFinding {
  return isRecord(value) && typeof value.Package === 'string' && isSeverity(value.Severity) &&
    Object.values(value).every(field => typeof field === 'string');
}

export interface ScanData {
  provenance: OsvProvenance;
  scanId: string;
  timeStamp: string;
  vulnerabilites: ScanObject;
  everything: ScanFinding[];
}

export interface ScanResult extends ScanData {
  saved: boolean;
  savedBatch?: string;
  savedCount?: number;
}

export function isScanData(value: unknown): value is ScanData {
  return isRecord(value) && typeof value.timeStamp === 'string' &&
    typeof value.scanId === 'string' && value.scanId.length > 0 &&
    isOsvProvenance(value.provenance) && value.provenance.configuration === osvConfig &&
    validCounts(value.vulnerabilites) && Array.isArray(value.everything) && value.everything.every(validFinding);
}

export function isScanResult(value: unknown): value is ScanResult {
  return isRecord(value) && typeof value.saved === 'boolean' &&
    (value.savedBatch === undefined || typeof value.savedBatch === 'string') &&
    (value.savedCount === undefined || (typeof value.savedCount === 'number' && Number.isSafeInteger(value.savedCount) && value.savedCount >= 0)) &&
    isScanData(value);
}
