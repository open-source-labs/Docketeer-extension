import type { HistoryScan } from '../../../models/docker/ImageService';
import { addCounts, emptyCounts } from '../../../models/scans/severityCounts';

// Timestamps are localized display strings. Keep record order and identity even when
// multiple saved revisions have the same displayed time.
export function projectScanHistory(history: HistoryScan[], selectedIds: ReadonlySet<string>) {
  const rows = history.filter(row => !selectedIds.size || selectedIds.has(row.id));
  const names = new Set<string>();
  const byRow = rows.map(row => {
    const points = new Map<string, { counts: ReturnType<typeof emptyCounts>; amount: number }>();
    let total = 0;
    for (const image of row.imagesList) {
      if (!row.comparable && image.coverage !== 'queried') continue;
      names.add(image.ScanName);
      const point = points.get(image.ScanName) ?? { counts: emptyCounts(), amount: 0 };
      const amount = addCounts(point.counts, image.Vulnerabilities);
      point.amount += amount;
      total += amount;
      points.set(image.ScanName, point);
    }
    return { points, total: row.comparable===false ? null : total };
  });
  const series = [...names].map(name => {
    const points = byRow.map(row => row.points.get(name));
    const counts = points.map(point => point?.counts);
    const data = points.map(point => point?.amount ?? null);
    return { name, counts, data };
  });
  return { labels: rows.map(row => row.timeStamp), series,
    changes: byRow.map(({ total }, index) => total===null || byRow[index-1]?.total===null ? null : total - (byRow[index - 1]?.total ?? total)) };
}
