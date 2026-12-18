import { useState } from 'react';
import { isContainerIdentity, type ContainerIdentity } from '../../../../backend/contracts/writableLayer';
import { isRecord } from '../../../../backend/contracts/record';
import styles from './Metrics.module.css';

type Metric = 'cpu' | 'memory';
export type Reading = ContainerIdentity & Record<Metric, number | null>;
export function isReading(value: unknown): value is Reading {
  return isRecord(value) && isContainerIdentity(value) && [value.cpu,value.memory].every(
    n => n === null || (typeof n === 'number' && Number.isFinite(n) && n >= 0));
}

export default function TopContainers({readings, time, state, inspect}: {
  readings: Reading[]; time: number | null; state: string; inspect: (id:string, metric:Metric) => void;
}) {
  const [metric,setMetric] = useState<Metric>('cpu');
  const ranked = readings.flatMap(row => {
    const value = row[metric];
    return value === null ? [] : [{id:row.id, name:row.name, value}];
  }).sort((a,b) => b.value - a.value || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).slice(0,5);
  const max = ranked[0]?.value ?? 0;
  return <section className={styles.ranking} aria-label="Top containers">
    <header><div><h2>Top containers</h2>{time !== null && <small>
      <time dateTime={new Date(time).toISOString()}>{new Date(time).toLocaleString()}</time>
      {state === 'partial' && ' · Partial collection'}{state === 'unavailable' && ' · Last successful collection'}
    </small>}</div>
    <div role="group" aria-label="Rank containers by">{(['cpu','memory'] as const).map(m =>
      <button key={m} type="button" aria-pressed={metric===m} onClick={()=>setMetric(m)}>{m === 'cpu' ? 'CPU' : 'Memory'}</button>)}</div></header>
    {ranked.length ? <ol>{ranked.map(row => <li key={row.id}><button type="button" onClick={()=>inspect(row.id,metric)}>
      <span>{row.name}</span><strong title={metric === 'cpu' ? row.value+'% of one CPU' : row.value+' bytes'}>{row.value.toLocaleString(undefined,{maximumFractionDigits: 2})}{metric === 'cpu' ? '%' : ' B'}</strong>
      <span className={styles.rankTrack} aria-hidden="true"><i style={{width:(max ? row.value/max*100 : 0)+'%'}} /></span>
    </button></li>)}</ol> : <p>No {metric === 'cpu' ? 'CPU' : 'memory'} readings in this collection.</p>}
  </section>;
}
