import { useLightAppearance } from '../../../models/useLightAppearance';
import ScanComparison from "./ScanComparison";
import { type CSSProperties, useMemo, useState } from 'react';
import styles from './CompareModal.module.css';
import type { HistoryScan } from '../../../models/docker/ImageService';
import LinePlot from '../../LinePlot';
import { projectScanHistory } from './scanHistory';
import { totalCounts } from '../../../models/scans/severityCounts';
import { severityLevels } from '../../../../../backend/contracts/scan';
function seriesStyle(name: string, light: boolean) {
  let hash = 0;
  for (const character of name) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
  return { borderColor: `hsl(${hash % 360} 70% ${light ? 32 : 72}%)`, marker: hash % 6 };
}

export default function ComparisonContent({ history }: { history: HistoryScan[] | null }) {
  const light = useLightAppearance();
  const [selectedId, setSelectedId] = useState('');
  const [hidden, setHidden] = useState(new Set<string>());
  const [showChanges, setShowChanges] = useState(false);
  const comparableCount = history?.filter(scan => scan.comparable || scan.imagesList.some(image => image.coverage === 'queried')).length ?? 0;
  const index = selectedId ? history?.findIndex(scan => scan.id === selectedId) ?? -1 : (history?.length ?? 0) - 1;
  const row = history?.[index];
  const queried = row?.imagesList.filter(image => image.coverage !== 'unsupported');
  const projection = useMemo(() => projectScanHistory(history ?? [], new Set()), [history]);
  const datasets = projection.series.map(({name, data, counts}) => ({
    name, ...seriesStyle(name, light), points: data.map((y,x) => ({x,y})),
    describe: (_point: unknown, i: number) => [name, 'Total matches: '+data[i],
      ...severityLevels.map(level => level+': '+(counts[i]?.[level] ?? 0)), projection.labels[i]].join('\n'),
  }));

  return <>
    {comparableCount >= 2 && projection.changes.some((value,i) => i > 0 && value !== null) && <button className={styles.action} type="button" aria-pressed={showChanges}
          onClick={() => setShowChanges(value => !value)}>Show changes between scans</button>}
				{/* Line Chart */}
				{comparableCount >= 2 && datasets.length > 0 && <div className={styles.graphContainer}>
					<h3 className={styles.chartTitle}>Package matches by image</h3>
          <div className={styles.lineCanvas}>
						<LinePlot label="Vulnerability counts by saved scan" start={0} end={projection.labels.length-1}
              series={datasets.filter(d => !hidden.has(d.name)).map(d => ({...d, color:d.borderColor}))}
              ticks={width => {
                const last = projection.labels.length-1;
                const count = Math.min(last+1, Math.max(2,Math.min(5,Math.floor(width/110))));
                return Array.from({length:count}, (_,i) => {
                  const value = Math.round(i*last/(count-1));
                  return {value, label:projection.labels[value]!.split(', ').reverse().join('\n')};
                });
              }}
              changes={showChanges ? projection.changes : undefined} crosshair />
					</div>
          <div className={styles.legend} role="group" aria-label="Plotted images">
            {datasets.map(series => <button type="button" key={series.name}
              style={{ '--series-color': series.borderColor } as CSSProperties}
              aria-pressed={!hidden.has(series.name)} onClick={() => setHidden(previous => {
                const next = new Set(previous);
                if (next.has(series.name)) next.delete(series.name);
                else next.add(series.name);
                return next;
              })}>{series.name}</button>)}
          </div>
				</div>}
        {history && history.length >= 2 && <ScanComparison history={history}/>}
        {row && history && (
          <section key={row.id} className={styles.results}>
            <header className={styles.scanHeader}>
              <h3>{row.timeStamp}</h3>
              {history.length > 1 && <nav aria-label="Saved scan details">
                <button className={styles.action} disabled={index <= 0} onClick={() => setSelectedId(history[index - 1]!.id)}>Older</button>
                <button className={styles.action} disabled={index >= history.length - 1} onClick={() => setSelectedId(history[index + 1]!.id)}>Newer</button>
              </nav>}
            </header>
            <p>{row.imagesList.length} finished · {row.failedImages?.length ?? 0} failed · {queried?.length
              ? queried.reduce((sum, image) => sum + totalCounts(image.Vulnerabilities), 0) + ' package matches'
              : 'Package matches unavailable'}</p>
            <div tabIndex={0} role="region" aria-label={`Image results for ${row.timeStamp}`}>
              <table className={styles.savedResults}><thead><tr><th scope="col">Image</th><th scope="col">Coverage</th><th scope="col">Matches</th></tr></thead>
              <tbody>{row.failedImages?.map(({name,reason},i) => <tr key={'failed'+i}><th scope="row">{name}{reason && <small>{reason}</small>}</th><td><span data-coverage="failed">Failed</span></td><td>—</td></tr>)}
              {row.imagesList.map((image,i) => <tr key={i}><th scope="row">{image.ScanName}</th>
                <td><span data-coverage={image.coverage ?? 'queried'}>{image.coverage === 'partial' ? 'Partial' :
                  image.coverage === 'unsupported' ? 'Unsupported' : image.coverage === 'queried' || !image.coverage ? 'Queried' : image.coverage}</span></td>
                <td>{image.coverage === 'unsupported' ? '—' : totalCounts(image.Vulnerabilities)}</td></tr>)}</tbody></table>
            </div>
          </section>
        )}
  </>;
}
