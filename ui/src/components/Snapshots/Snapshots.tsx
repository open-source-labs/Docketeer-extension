import { useEffect, useState } from 'react';
import { isRecord } from '../../../../backend/contracts/record';
import { isLinuxResources } from '../../../../backend/contracts/engineResources';
import { isDataCapacity } from '../../../../backend/contracts/dataCapacity';
import { historyMetrics, type HistoryMetric } from '../../../../backend/contracts/monitoring';
import { ddClientRequest } from '../../models/ddClientRequest';
import { formatBytes } from '../Containers/containerMetrics';
import page from '../Page.module.css';
import styles from './Snapshots.module.css';

type Entry = { id: string; captured_ms: number };
const base = '/api/docker/monitoring/snapshots';
function isEntry(value: unknown): value is Entry {
  return isRecord(value) && typeof value.id === 'string' && Number.isSafeInteger(value.captured_ms);
}

function parseSnapshot(value: unknown) {
  if (!isRecord(value) || value.kind !== 'monitoring.snapshot.v1' || !isLinuxResources(value.vm) ||
      !isRecord(value.collection) || !Array.isArray(value.collection.rows) || typeof value.collection.completedAt !== 'number') throw Error();
  const members = new Map<string, { name: string; values: Record<string, unknown> }>();
  for (const row of value.collection.rows) {
    if (!isRecord(row) || typeof row.id !== 'string' || typeof row.name !== 'string' || !isRecord(row.values)) throw Error();
    members.set(row.id, { name: row.name, values: row.values });
  }
  return { vm: value.vm, available: isDataCapacity(value.capacity) ? Number(value.capacity.available) : null,
    members, includesContainers: value.scope !== 'linux-environment' };
}

function useSnapshot(id: string) {
  const [result, setResult] = useState<{ id: string; data: ReturnType<typeof parseSnapshot> | null }>();
  useEffect(() => {
    if (!id) return;
    const c = new AbortController();
    ddClientRequest(base + '/' + encodeURIComponent(id), 'GET', {}, {}, c.signal).then(parseSnapshot)
      .then(data => { if (!c.signal.aborted) setResult({ id, data }); })
      .catch(() => { if (!c.signal.aborted) setResult({ id, data: null }); });
    return () => c.abort();
  }, [id]);
  return result?.id === id ? result.data : undefined;
}

type Row = { id: string; name: string; first?: number | null; second?: number | null; status?: string };
function number(value: unknown) { return typeof value === 'number' && Number.isFinite(value) ? value : null; }
function format(value: number, unit: string) {
  if (unit.startsWith('bytes')) return formatBytes(String(value), true) + (unit.endsWith('/s') ? '/s' : '');
  return value.toLocaleString(undefined, { maximumSignificantDigits: 5 });
}
function ComparisonTable({ title, label, rows, unit }: { title: string; label: string; rows: Row[]; unit: string }) {
  return <div className={styles.scroll}><table aria-label={title}>
    <thead><tr>{[label, 'First', 'Second', 'Change'].map(col => <th scope="col" key={col}>{col}</th>)}</tr></thead>
    <tbody>{rows.map(row => {
      const delta = row.first != null && row.second != null ? row.second - row.first : null;
      const value = (v: Row['first']) => v === undefined ? '—' : v === null ? 'Unavailable' : format(v, unit);
      return <tr key={row.id} data-unchanged={delta === 0 && !row.status}><th scope="row">{row.name}</th><td data-label="First">{value(row.first)}</td><td data-label="Second">{value(row.second)}</td>
        <td data-label="Change" className={delta || row.status ? styles.changed : undefined}>{row.status ?? (delta === null ? '—' : delta === 0 ? '0' :
          (delta > 0 ? '+' : '−') + format(Math.abs(delta), unit) + (unit.startsWith('%') ? ' pp' : ''))}</td></tr>;
    })}</tbody>
  </table></div>;
}

export default function Snapshots() {
  const [items, setItems] = useState<Entry[]>([]);
  const [request, loadPage] = useState({ cursor: '' });
  const [more, setMore] = useState('');
  const [indexState, setIndexState] = useState('loading');
  const [first, selectFirst] = useState('');
  const [second, selectSecond] = useState('');
  const [metric, setMetric] = useState<HistoryMetric>('cpu');
  const a = useSnapshot(first), b = useSnapshot(second);
  useEffect(() => {
    const { cursor } = request;
    const c = new AbortController();
    ddClientRequest(base + (cursor ? '?before=' + encodeURIComponent(cursor) : ''), 'GET', {}, {}, c.signal).then(value => {
      if (!isRecord(value) || !Array.isArray(value.rows) || !value.rows.every(isEntry) ||
        (value.more !== null && typeof value.more !== 'string')) throw Error();
      if (c.signal.aborted) return;
      const rows = value.rows;
      setItems(previous => [...new Map([...previous, ...rows].map(row => [row.id, row])).values()]);
      setMore(value.more ?? ''); setIndexState('ready');
      if (!cursor) { selectFirst(rows[1]?.id ?? rows[0]?.id ?? ''); selectSecond(rows.length > 1 ? rows[0]?.id ?? '' : ''); }
    }).catch(() => { if (!c.signal.aborted) setIndexState('error'); });
    return () => c.abort();
  }, [request]);

  const containerRows: Row[] = Array.from(new Set([...(a?.members.keys() ?? []), ...(b?.members.keys() ?? [])]), id => {
    const left = a?.members.get(id), right = b?.members.get(id);
    return { id, name: (right ?? left)!.name + ' (' + id.slice(0, 12) + ')',
      first: left ? number(left.values[metric]) : undefined, second: right ? number(right.values[metric]) : undefined,
      status: a?.includesContainers && b?.includesContainers && (!left || !right) ? (left ? 'First only' : 'Second only') : undefined };
  });
  const systemRows: Row[] = ([
    ['Memory available', a?.vm.memoryAvailable, b?.vm.memoryAvailable], ['Memory total', a?.vm.memoryTotal, b?.vm.memoryTotal],
    ['Swap free', a?.vm.swapFree, b?.vm.swapFree], ['Swap total', a?.vm.swapTotal, b?.vm.swapTotal],
    ['Data filesystem available', a?.available, b?.available],
  ] as const).map(([name, left, right]) => ({ id: name, name, first: left, second: right }));
  const [measurement, unit] = historyMetrics[metric];
  return <main className={page.page}><h1>Compare snapshots</h1>
    <section className={page.panel}>
      {items.length > 0 && <div className={styles.pickers}>{(['First', 'Second'] as const).map(side =>
        <label key={side}>{side} snapshot<select value={side === 'First' ? first : second}
          onChange={e => (side === 'First' ? selectFirst : selectSecond)(e.target.value)}>
          <option value="">Choose a saved snapshot</option>{items.map(row =>
            <option key={row.id} value={row.id}>{new Date(row.captured_ms).toLocaleString()} ({row.id.slice(0, 8)})</option>)}
        </select></label>)}</div>}
      {indexState === 'loading' && <p role="status">Loading snapshots…</p>}
      {indexState === 'error' && <p role="alert">The snapshot index could not be loaded.</p>}
      {indexState === 'ready' && !items.length && <><p>No saved snapshots.</p><a href="#/metrics">Open Metrics to save a snapshot</a></>}
      {(more || indexState === 'error') && <button type="button" disabled={indexState === 'loading'}
        onClick={() => { setIndexState('loading'); loadPage({ cursor: more }); }}>
        {more ? 'Older snapshots' : 'Retry loading snapshots'}
      </button>}
      {((first && a === undefined) || (second && b === undefined)) && <p role="status">Loading snapshot…</p>}
      {a === null && <p role="alert">First snapshot could not be loaded.</p>}
      {b === null && <p role="alert">Second snapshot could not be loaded.</p>}
    </section>
    {(a || b) && <>
      <section className={page.panel}><h2>Containers</h2>
        {(a?.includesContainers === false || b?.includesContainers === false) && <p>Linux-only snapshots exclude container readings.</p>}
        {containerRows.length ? <><label className={styles.measure}>Recorded measurement<select value={metric} onChange={e=>setMetric(e.target.value as HistoryMetric)}>
          {Object.entries(historyMetrics).map(([key,[name]]) => <option key={key} value={key}>{name}</option>)}</select></label>
          <h3>{measurement} ({unit})</h3><ComparisonTable title={measurement + ' (' + unit + ')'} label="Container" rows={containerRows} unit={unit} /></>
          : <p>No container readings.</p>}
      </section>
      <section className={page.panel}><h2>Docker Engine and storage</h2>
        <ComparisonTable title="Docker Engine and storage" label="Measurement" rows={systemRows} unit="bytes" />
      </section>
    </>}
  </main>;
}
