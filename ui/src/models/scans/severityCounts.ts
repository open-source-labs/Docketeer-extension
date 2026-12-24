import { severityLevels, type ScanObject } from '../../../../backend/contracts/scan';

export function emptyCounts() {
  return { Critical: 0, High: 0, Medium: 0, Low: 0, Negligible: 0, Unknown: 0 };
}

export function addCounts(total: ReturnType<typeof emptyCounts>, counts?: ScanObject) {
  let added = 0;
  for (const level of severityLevels) {
    const count = counts?.[level] ?? 0;
    total[level] += count;
    added += count;
  }
  return added;
}

export function totalCounts(counts: ScanObject) {
  return severityLevels.reduce((sum, level) => sum + (counts[level] ?? 0), 0);
}
