import { useEffect, useRef, useState } from 'react';
import { isContainerIdentity, isWritableLayer, type ContainerIdentity } from '../../../../backend/contracts/writableLayer';
import { ddClientRequest } from '../../models/ddClientRequest';
import { formatBytes } from '../Containers/containerMetrics';
import styles from './Metrics.module.css';

type Reading = ContainerIdentity & {bytes: string | null; observedAt: string | null};

function Comparison() {
  const [choices, setChoices] = useState<ContainerIdentity[]>([]);
  const [selected, select] = useState('');
  const [rows, show] = useState<Reading[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    ddClientRequest('/api/docker/container/identities', 'GET', {}, {}, controller.signal).then(result => {
      if (!Array.isArray(result) || !result.every(isContainerIdentity)) throw new Error();
      if (!controller.signal.aborted) {
        setChoices(result);
        select(result[0]?.id ?? '');
      }
    }).catch(() => { if (!controller.signal.aborted) setError('Could not load containers.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); pending.current?.abort(); };
  }, []);

  async function measure() {
    const choice = choices.find(row => row.id === selected);
    if (!choice || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    const row: Reading = { ...choice, bytes: null, observedAt: null };
    try {
      const result = await ddClientRequest('/api/docker/container/' + choice.id + '/writable-layer', 'GET', {}, {}, controller.signal);
      if (!isWritableLayer(result) || result.id !== choice.id) throw new Error();
      row.bytes = result.bytes;
      row.observedAt = result.observedAt;
    } catch { if (!controller.signal.aborted) setError('The Engine could not confirm this measurement.'); }
    finally {
      if (!controller.signal.aborted) {
        show(prior => [...prior.filter(item => item.id !== row.id), row].slice(-8));
        setBusy(false);
      }
      pending.current = null;
    }
  }

  const maximum = Math.max(1, ...rows.map(row => Number(row.bytes)));
  return <>
    <p>Shows files created or changed in the container’s writable layer. Excludes Docker-managed logs, volumes, bind mounts and other external storage.</p>
    <label>Container <select value={selected} disabled={!choices.length} onChange={e => select(e.target.value)}>
      {choices.map(row => <option key={row.id} value={row.id}>{row.name} ({row.id.slice(0, 12)})</option>)}
    </select></label>
    <button type="button" onClick={measure} disabled={busy || !selected}>Measure</button>
    {loading && <p role="status">Loading containers…</p>}
    {!loading && !error && !choices.length && <p>No containers available.</p>}
    {busy && <p role="status">Measuring…</p>}
    {error && <p role="alert">{error}</p>}
    {rows.length > 0 && <table className={styles.layerTable} aria-label="Latest writable layer readings">
      <thead><tr><th scope="col">Container</th><th scope="col">Writable layer size</th><th scope="col">Observed</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}><th scope="row">{row.name}<small className={styles.identifier}>{row.id.slice(0, 12)}</small></th>
        <td data-label="Writable layer size">{formatBytes(row.bytes, true)}{row.bytes !== null && <span aria-hidden="true" className={styles.layerBar}
          style={{width: (100 * Number(row.bytes) / maximum) + '%'}} />}</td>
        <td data-label="Observed">{row.observedAt ? <time dateTime={row.observedAt}>{new Date(row.observedAt).toLocaleString()}</time> : 'Unavailable'}</td>
      </tr>)}</tbody></table>}
  </>;
}

export default function LayerComparison() {
  return <section className={styles.layerCompare}>
    <h2>Writable layer size</h2>
    <Comparison />
  </section>;
}
