import { useLightAppearance } from '../../../models/useLightAppearance';
import ScanComparison from "./ScanComparison";
import ScanDialog from '../../ScanDialog';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import styles from './CompareModal.module.css';
import type { HistoryScan } from '../../../models/docker/ImageService';
import {
	Chart as ChartJS,
	Tooltip as ChartToolTip,
	Legend,
	LineElement,
	PointElement,
	CategoryScale,
	LinearScale,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { ImageService } from '../../../models/docker/ImageService';
import { projectScanHistory } from './scanHistory';
import { changeCards, createCrosshair } from './historyOverlays';
import { severityLevels } from '../../../../../backend/contracts/scan';
import type { ChartOptions } from 'chart.js';

ChartJS.register(
	ChartToolTip,
	Legend,
	LineElement,
	PointElement,
	CategoryScale,
	LinearScale
);

// Bright line colors and point shapes distinguish image tags and stay stable when filtering dates.
const pointStyles = ['circle', 'rect', 'rectRounded', 'rectRot', 'star', 'triangle'] as const;
function seriesStyle(name: string, light: boolean) {
  let hash = 0;
  for (const character of name) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
  return { borderColor: `hsl(${hash % 360} 70% ${light ? 32 : 72}%)`, pointStyle: pointStyles[hash % pointStyles.length] };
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
  const [crosshairLabel] = useState(createCrosshair);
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
  const data = useMemo(() => ({
    labels: projection.labels,
    datasets: projection.series.map(({ name, data }) => ({
      label: name, data, ...seriesStyle(name, light), hidden: hidden.has(name),
      borderWidth: 2, pointRadius: 3, pointHoverRadius: 5, pointHitRadius: 9,
      pointBackgroundColor: seriesStyle(name, light).borderColor, pointBorderColor: '#18212a',
    })),
  }), [projection, hidden, light]);
  const options: ChartOptions<'line'> = {
    maintainAspectRatio: false,
    animation: false,
		layout: {
			padding: {
				bottom: showChanges ? 75 : 0,
			},
		},
		plugins: {
      changeCards: { changes: showChanges ? projection.changes : [] },
      legend: { display: false },
      datalabels: { display: false },
			tooltip: {
				// configurate tooltip on hover on each data dot
				usePointStyle: true,
				callbacks: {
					title: (ctx) => {
						return ctx[0]?.dataset.label ?? '';
					},
					label: (ctx) => {
            const counts = projection.series[ctx.datasetIndex]?.counts[ctx.dataIndex];
            return [
              `Total matches: ${ctx.formattedValue}`,
              ...severityLevels.map(level => `${level}: ${counts?.[level] ?? 0}`),
            ];
					},
					footer: (ctx) => {
						return ctx[0]?.label ?? '';
					},
				},
				titleFont: {
					size: 15,
				},
				bodyFont: {
					size: 14,
				},
				backgroundColor: '#000f1c',
				borderWidth: 2,
        borderColor: ctx => data.datasets[ctx.tooltip.dataPoints?.[0]?.datasetIndex ?? 0]?.borderColor ?? '#086afc',
			},
		},
    scales: {
      x: {
        grid: { display: false }, border: { color: '#536171' },
        ticks: { color: light ? '#41546b' : '#c5d0dd', maxTicksLimit: 5, maxRotation: 0, padding: 8,
          callback(value) {
            const label = this.getLabelForValue(Number(value));
            const parts = label.split(', ');
            return parts.length === 2 ? [parts[1]!, parts[0]!] : label;
          },
        },
      },
      y: {
        beginAtZero: true, border: { display: false },
        ticks: { color: light ? '#41546b' : '#c5d0dd', maxTicksLimit: 6, precision: 0, padding: 8 },
        grid: { color: light ? '#dce5ee' : '#34414d', drawTicks: false },
      },
    },
	};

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
				{comparableCount >= 2 && data.datasets.length > 0 && <div className={styles.graphContainer}>
					<h3 className={styles.chartTitle}>Package matches by image</h3>
          <div className={styles.lineCanvas}>
						{data.datasets.length > 0 && <Line aria-label="Vulnerability counts by saved scan"
							data={data}
							options={options}
							plugins={[crosshairLabel, changeCards]}
						/>}
					</div>
          <div className={styles.legend} role="group" aria-label="Plotted images">
            {data.datasets.map(series => <button type="button" key={series.label}
              style={{ '--series-color': series.borderColor } as CSSProperties}
              aria-pressed={!series.hidden} onClick={() => setHidden(previous => {
                const next = new Set(previous);
                if (next.has(series.label)) next.delete(series.label);
                else next.add(series.label);
                return next;
              })}>{series.label}</button>)}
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
