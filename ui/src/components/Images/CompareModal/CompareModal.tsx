import { useLightAppearance } from '../../../models/useLightAppearance';
import ScanComparison from "./ScanComparison";
import ScanDialog from '../../ScanDialog';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import styles from './CompareModal.module.css';
import type { HistoryScan } from '../../../models/docker/ImageService';
import LinePlot from '../../LinePlot';
import { ImageService } from '../../../models/docker/ImageService';
import { projectScanHistory } from './scanHistory';
import { severityLevels } from '../../../../../backend/contracts/scan';
function seriesStyle(name: string, light: boolean) {
  let hash = 0;
  for (const character of name) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
  return { borderColor: `hsl(${hash % 360} 70% ${light ? 32 : 72}%)`, marker: hash % 6 };
}

export default function CompareModal({ onClose }: { onClose: () => void }) {
  const light = useLightAppearance();
  const [history, setHistory] = useState<HistoryScan[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [pageRequest, setPageRequest] = useState<{ before?: string }>({});
  const [error, setError] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [hidden, setHidden] = useState(new Set<string>());
  const [showChanges, setShowChanges] = useState(false);
  const comparableLoaded = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    ImageService.getHistory(controller.signal, pageRequest.before).then(page => {
      if (controller.signal.aborted) return;
      setHistory(previous => [...page.records, ...(previous ?? [])]);
      setNext(page.next);
      comparableLoaded.current += page.records.filter(scan =>
        scan.comparable || scan.imagesList.some(image => image.coverage === 'queried')).length;
      if (page.next && comparableLoaded.current < 2 && pageRequest.before !== page.next) {
        setPageRequest({ before: page.next });
      }
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [pageRequest]);

  const comparableCount = history?.filter(scan => scan.comparable || scan.imagesList.some(image => image.coverage === 'queried')).length ?? 0;
  const index = selectedId ? history?.findIndex(scan => scan.id === selectedId) ?? -1 : (history?.length ?? 0) - 1;
  const row = history?.[index];
  const projection = useMemo(() => projectScanHistory(history ?? [], new Set()), [history]);
  const datasets = projection.series.map(({name, data, counts}) => ({
    name, ...seriesStyle(name, light), points: data.map((y,x) => ({x,y})),
    describe: (_point: unknown, i: number) => [name, 'Total matches: '+data[i],
      ...severityLevels.map(level => level+': '+(counts[i]?.[level] ?? 0)), projection.labels[i]].join('\n'),
  }));

	return (
		<ScanDialog label="OSV package match history" title="OSV package match history" closeLabel="Close scan history" wide onClose={onClose}>
				<div>
					{error && <p role="alert">Could not load scan history.</p>}
          {history === null ? !error && (
						<progress className={styles.loading} aria-label="Loading scan comparison" />
					) : history.length === 0 ? <p>No saved scans.</p> : null}
          {next && <button className={styles.action} disabled={!error && pageRequest.before === next} onClick={() => {
            setError(false);
            setPageRequest({ before: next });
          }}>Load older scans</button>}
				</div>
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
            <p>{row.imagesList.length} finished · {row.failedImages?.length ?? 0} failed · {row.imagesList.reduce((sum, image) =>
              sum + Object.values(image.Vulnerabilities).reduce((n, value) => n + value, 0), 0)} package matches</p>
            <div tabIndex={0} role="region" aria-label={`Image results for ${row.timeStamp}`}>
              <table className={styles.savedResults}><thead><tr><th scope="col">Image</th><th scope="col">Coverage</th><th scope="col">Matches</th></tr></thead>
              <tbody>{row.failedImages?.map(({name,reason},i) => <tr key={'failed'+i}><th scope="row">{name}{reason && <small>{reason}</small>}</th><td><span data-coverage="failed">Failed</span></td><td>—</td></tr>)}
              {row.imagesList.map((image,i) => <tr key={i}><th scope="row">{image.ScanName}</th>
                <td><span data-coverage={image.coverage ?? 'queried'}>{image.coverage === 'partial' ? 'Partial' :
                  image.coverage === 'unsupported' ? 'Unsupported' : image.coverage === 'queried' || !image.coverage ? 'Queried' : image.coverage}</span></td><td>{Object.values(image.Vulnerabilities).reduce((n,value) => n + value, 0)}</td></tr>)}</tbody></table>
            </div>
          </section>
        )}
		</ScanDialog>
	);
}
