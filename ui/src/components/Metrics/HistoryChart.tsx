import { useLightAppearance } from '../../models/useLightAppearance';
import { isInterfaceId } from '../../../../backend/contracts/interfaceHistory';
import { linuxMetrics, isLinuxMetric, type LinuxMetric } from '../../../../backend/contracts/linuxHistory';
import TopContainers, { isReading, type Reading } from './TopContainers';
import NativeAlerts from './NativeAlerts';
import { isAlertReport, type AlertReport } from '../../../../backend/contracts/nativeAlerts';
import NativeSnapshotSave from '../Snapshots/NativeSnapshotSave';
import { useEffect, useState } from 'react';
import { Chart as ChartJS, LineElement, LinearScale, PointElement, Tooltip, Legend } from 'chart.js';
import { Line } from 'react-chartjs-2';
import { historyMetrics, isPoint, type HistoryMetric, type HistoryPoint } from '../../../../backend/contracts/monitoring';
import { isContainerIdentity, type ContainerIdentity } from '../../../../backend/contracts/writableLayer';
import { isRecord } from '../../../../backend/contracts/record';
import { ddClientRequest } from '../../models/ddClientRequest';
import styles from './Metrics.module.css';

ChartJS.register(LineElement, LinearScale, PointElement, Tooltip, Legend);
type Series = {container: ContainerIdentity; points: HistoryPoint[]; step:number; partial:boolean};
type Measurement = Omit<Series, 'container'> & {id:string};
type Status = {readings?:Reading[];interfaces:ContainerIdentity[];interfacesObserved:number;interfacesEligible:number;alerts:AlertReport|null;state:string;observed:number;running:number;lastSweep:number|null;containers:ContainerIdentity[]};
function isStatus(x:unknown): x is Status {
  return isRecord(x) && (x.readings === undefined || (Array.isArray(x.readings) && x.readings.every(isReading))) && (x.alerts===null || isAlertReport(x.alerts)) && typeof x.state==='string' && typeof x.observed==='number' &&
    typeof x.running==='number' && (x.lastSweep===null || typeof x.lastSweep==='number') &&
    Array.isArray(x.containers) && x.containers.every(isContainerIdentity) && typeof x.interfacesObserved==='number' &&
    typeof x.interfacesEligible==='number' && Array.isArray(x.interfaces) && x.interfaces.every(v=>isRecord(v) && isInterfaceId(v.id) && typeof v.name==='string');
}
const clockLabel = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dateLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const timestamp = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric',
  hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });

function timeTicks(start: number, end: number, hours: number, width: number) {
  const compact = width < 540;
  const tick = new Date(start);
  tick.setSeconds(0, 0);
  const values: { value: number }[] = [];
  if (hours <= 24) {
    const minutes = hours === 1 ? (compact ? 20 : 10) : (compact ? 360 : 240);
    tick.setHours(0, 0, 0, 0);
    const step = minutes * 60_000;
    const first = tick.getTime() + Math.ceil((start - tick.getTime()) / step) * step;
    for (let value = first; value <= end; value += step) values.push({ value });
  } else {
    const days = hours === 168 ? (compact ? 2 : 1) : (compact ? 10 : 5);
    tick.setHours(0, 0, 0, 0);
    if (tick.getTime() < start) tick.setDate(tick.getDate() + 1);
    while (tick.getTime() <= end) {
      values.push({ value: tick.getTime() });
      tick.setDate(tick.getDate() + days);
    }
  }
  return values;
}

function graphPoints(series: Series) {
  const data: {x:number;y:number|null}[]=[];
  let last:HistoryPoint|undefined;
  for (const point of series.points) {
    if (last && (point.segment!==last.segment || point.t-last.t>series.step)) data.push({x:point.t,y:null});
    data.push({x:point.t,y:point.v});
    last=point;
  }
  return data;
}

function ResourcePlots({ series, unit, label, hours, windowEnd }: { series: Series[]; unit: string; label: string; hours: number; windowEnd: number }) {
  const light = useLightAppearance();
  const seriesColors = light ? ['#23639a', '#99510c'] : ['#8dccf3', '#efb778'];
  const axisText = light ? '#41546b' : '#afbdcc';
  const gridColor = light ? '#dce5ee' : '#34414d';
  const format = (n: number | null | undefined) => {
    if (n == null) return 'Unavailable';
    if (unit.startsWith('bytes')) {
      const power = Math.min(4, Math.floor(Math.log2(Math.max(1,n)) / 10));
      return (n / 1024 ** power).toLocaleString(undefined,{maximumFractionDigits:2}) + ' ' +
        ['B','KiB','MiB','GiB','TiB'][power] + (unit.endsWith('/s') ? '/s' : '');
    }
    return n.toLocaleString() + (unit.startsWith('%') ? '%' : ' ' + unit);
  };
  return <div className={styles.windowSummaries}>{series.map((s,i) => {
    const measured = s.points.flatMap(p => p.v === null ? [] : [p.v]);
    return <div className={styles.windowSummary} key={s.container.id}>
      <h3 style={{borderColor:seriesColors[i]}}>{s.container.name}</h3>
      <dl><div><dt>Latest mean</dt><dd>{format(s.points[s.points.length - 1]?.v)}</dd></div>
        <div><dt>Highest mean</dt><dd>{format(measured.length ? Math.max(...measured) : null)}</dd></div></dl>
      {measured.length ? (
<div className={styles.historyChart}><Line aria-label={s.container.name+' '+label+' in '+unit} options={{responsive:true,maintainAspectRatio:false,animation:false,color:axisText,
        plugins: { legend: {display:false}, tooltip: { callbacks: { title: items => items.length ? timestamp.format(Number(items[0]?.parsed.x)) : '' } } },
        scales:{x:{grid:{color:gridColor},type:'linear',min:windowEnd-hours*3_600_000,max:windowEnd,
          afterBuildTicks: scale => { scale.ticks = timeTicks(scale.min, scale.max, hours, scale.chart.width); },
          ticks:{color:axisText,maxRotation:0,autoSkip:true,autoSkipPadding:12,
            callback:n=>(hours <= 24 ? clockLabel : dateLabel).format(Number(n))}},y:{grid:{color:gridColor},beginAtZero:true,ticks:{color:axisText},title:{display:true,text:unit,color:axisText}}}}}
      data={{datasets:[{label:s.container.name,data:graphPoints(s),spanGaps:false,borderColor:seriesColors[i],borderDash:i?[5,3]:[],pointRadius:2}]}} /></div>
      ) : <p>No observations in this range.</p>}
    </div>;
  })}</div>;
}

function Readings({ series, label, unit }: { series: Series[]; label: string; unit: string }) {
  return <div className={styles.readings} role="region" aria-label="Historical readings" tabIndex={0}>
    <table className={styles.historyTable} aria-label={(series.length === 1 ? series[0]!.container.name + ' · ' : '') + label + ' (' + unit + ') by observation window'}>
      <thead><tr><th scope="col">Window start</th><th scope="col">Mean{unit.startsWith('%') ? ' (%)' : ' (' + unit + ')'}</th><th scope="col">Samples</th></tr></thead>
      {series.filter(s => s.points.length).map(s => <tbody key={s.container.id}>
        {series.length > 1 && <tr className={styles.readingGroup}><th scope="rowgroup" colSpan={3}>{s.container.name}</th></tr>}
        {s.points.slice().reverse().map(p => <tr key={p.segment + '-' + p.t}>
          <th scope="row"><time dateTime={new Date(p.t).toISOString()}>{new Date(p.t).toLocaleString()}</time></th>
          <td>{p.v === null ? 'Unavailable' : p.v.toLocaleString()}</td><td>{p.n}</td>
        </tr>)}
      </tbody>)}
    </table>
  </div>;
}

function pollVisible(refresh: (signal: AbortSignal) => Promise<void>, onFailure: () => void) {
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function poll(signal: AbortSignal) {
    refresh(signal).catch(() => {
      if (!signal.aborted) onFailure();
    }).finally(() => {
      if (!signal.aborted && !document.hidden) timer = setTimeout(() => poll(signal), 60_000);
    });
  }

  function stop() {
    clearTimeout(timer);
    controller?.abort();
  }

  function sync() {
    stop();
    if (document.hidden) return;
    controller = new AbortController();
    poll(controller.signal);
  }

  sync();
  document.addEventListener('visibilitychange', sync);
  return () => { stop(); document.removeEventListener('visibilitychange', sync); };
}

export default function HistoryChart() {
  const [status,setStatus]=useState<Status>();
  const [statusFailed,setStatusFailed]=useState(false);
  const [first,selectFirst]=useState(''), [second,selectSecond]=useState('');
  const [scope,setScope]=useState<'containers'|'linux'|'interfaces'>('containers');
  const [containerMetric,selectContainerMetric]=useState<HistoryMetric>('cpu');
  const [linuxMetric,selectLinuxMetric]=useState<LinuxMetric>('cpuBusy');
  const [direction,selectDirection]=useState<'rx'|'tx'>('rx');
  const [hours,setHours]=useState(1);
  const [measurements,setMeasurements]=useState<{key:string;rows:Measurement[];windowEnd:number}>();
  const [failedKey,setFailedKey]=useState<string>();
  const metric = scope==='linux' ? linuxMetric : scope==='interfaces' ? direction : containerMetric;
  const resources=(scope==='interfaces' ? status?.interfaces : status?.containers) ?? [];
  const selectedId=scope==='linux' ? 'linux' : first || resources[0]?.id || '';
  const comparedId=scope==='linux' ? '' : second;
  const statusReady=status!==undefined;
  const queryKey=JSON.stringify([scope,selectedId,comparedId,metric,hours]);
  const history=measurements?.key===queryKey ? measurements : undefined;
  const rangeFailed=failedKey===queryKey;

  useEffect(() => pollVisible(async signal => {
    const summary=await ddClientRequest('/api/docker/monitoring','GET',{},{},signal);
    signal.throwIfAborted();
    if (!isStatus(summary)) throw new Error();
    setStatus(summary);
    setStatusFailed(false);
  }, () => setStatusFailed(true)), []);

  useEffect(() => {
    if (!statusReady) return;
    return pollVisible(async signal => {
      const windowEnd=Date.now();
      const ids=[...new Set([selectedId,comparedId].filter(Boolean))];
      const rows=await Promise.all(ids.map(async id => {
        const route=scope==='interfaces' ? 'interfaces/'+id : id;
        const result=await ddClientRequest('/api/docker/monitoring/'+route+'?metric='+metric+'&hours='+hours,'GET',{},{},signal);
        if (!isRecord(result) || !Array.isArray(result.points) || !result.points.every(isPoint) || typeof result.step!=='number' || typeof result.partial!=='boolean') throw new Error();
        return {id,points:result.points,step:result.step,partial:result.partial};
      }));
      signal.throwIfAborted();
      setMeasurements({ key:queryKey, rows, windowEnd });
      setFailedKey(undefined);
    }, () => setFailedKey(queryKey));
  }, [statusReady,scope,selectedId,comparedId,metric,hours,queryKey]);

  if (statusFailed && !status) return <p role="alert">Historical measurements could not be loaded.</p>;
  if (!status) return <p role="status">Loading resource history…</p>;
  const series=history?.rows.map(({id,...row}) => ({...row,container:scope==='linux'
    ? {id,name:'Docker Engine Linux environment'} : resources.find(resource=>resource.id===id) ?? {id,name:id.slice(0,12)}})) ?? [];
  const choices=resources.map(c=><option key={c.id} value={c.id}>{c.name} ({c.id.slice(0,12)})</option>);
  const definitions=scope==='linux'?linuxMetrics:scope==='interfaces'?{rx:historyMetrics.rx,tx:historyMetrics.tx}:historyMetrics;
  const [label,unit]=isLinuxMetric(metric)?linuxMetrics[metric]:historyMetrics[metric];
  return <>
    <NativeAlerts report={status.alerts} />
    <dl className={styles.summary}>
      <div><dt>Running containers</dt><dd>{status.lastSweep !== null && (status.state === 'current' || status.state === 'partial') ? status.running : 'Unavailable'}</dd></div>
      <div><dt>Observed</dt><dd>{status.observed}</dd></div>
      <div><dt>Collection status</dt><dd>{status.state}</dd></div>
      <div><dt>Last collection</dt><dd>{status.lastSweep ? new Date(status.lastSweep).toLocaleString() : 'Awaiting first observation'}</dd></div>
    </dl>
    {statusFailed && <p role="status">Collection status could not be refreshed.</p>}
    <TopContainers readings={status.readings ?? []} time={status.lastSweep} state={status.state} inspect={(id, selected) => {
      setScope('containers'); selectFirst(id); selectSecond(''); selectContainerMetric(selected);
      document.getElementById('resource-history-heading')?.focus();
    }} />
    <section className={styles.layerCompare}>
      <h2 id="resource-history-heading" tabIndex={-1} className={styles.historyHeading}>Resource history</h2>
    <div className={styles.historyFilters}>
      <div><label htmlFor="history-scope">Resource scope</label> <select id="history-scope" value={scope} onChange={e=>{selectFirst('');selectSecond('');
        setScope(e.target.value==='linux'?'linux':e.target.value==='interfaces'?'interfaces':'containers');}}>
        <option value="containers">Docker containers</option><option value="linux">Docker Engine Linux environment</option><option value="interfaces">Network interfaces</option></select></div>
      {scope!=='linux' && <><div><label htmlFor="history-container">{scope==='interfaces'?'Interface':'Container'}</label> <select id="history-container" value={selectedId} onChange={e=>selectFirst(e.target.value)}>{choices}</select></div>
      <div><label htmlFor="history-comparison">Compare with</label> <select id="history-comparison" value={second} onChange={e=>selectSecond(e.target.value)}><option value="">None</option>{choices}</select></div></>}
      <div><label htmlFor="history-metric">Measurement</label> <select id="history-metric" value={metric} onChange={e=>{const selected=e.target.value;
        if (scope==='interfaces') selectDirection(selected==='tx'?'tx':'rx');
        else if (isLinuxMetric(selected)) selectLinuxMetric(selected); else selectContainerMetric(selected as HistoryMetric);}}>{Object.entries(definitions).map(([k,[name]])=><option key={k} value={k}>{name}</option>)}</select></div>
      <div><label htmlFor="history-range">Time range</label> <select id="history-range" value={hours} onChange={e=>setHours(Number(e.target.value))}>
        <option value={1}>Last hour</option><option value={24}>Last day</option><option value={168}>Last week</option><option value={720}>Last 30 days</option>
      </select></div>
    </div>
    {scope==='interfaces' && <p>Container rates sum identically named interfaces across covered running containers.
      Shared network namespaces may report the same traffic. Linux interfaces use the Engine environment’s counters.
      {' '}{status.interfacesObserved} of {status.interfacesEligible} interface groups selected in the last sweep.</p>}
    {metric==='swapBytes' && <p>Container swap usage is unavailable when Docker omits its usage counter. Swap allowance and VM swap have separate meanings.</p>}
    {rangeFailed && history && <p role="status">Refresh failed. Last updated {timestamp.format(history.windowEnd)}.</p>}
    {!history ? rangeFailed ? <p role="alert">Historical measurements could not be loaded.</p> : <p role="status">Loading measurements…</p> : series.some(s=>s.points.length) ? <>
      <ResourcePlots series={series} unit={unit} label={label} hours={hours} windowEnd={history.windowEnd} />
      {series.some(s=>s.partial) && <p>Showing the latest 512 buckets in this range.</p>}
      <Readings series={series} label={label} unit={unit} />
    </> : <p>No observations in this range.</p>}
    </section>
    <section className={styles.snapshot}><h2>Snapshot</h2><NativeSnapshotSave /></section>
  </>;
}
