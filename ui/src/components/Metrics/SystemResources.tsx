import { useEffect, useState, type ReactNode } from 'react';
import { isDataCapacity } from '../../../../backend/contracts/dataCapacity';
import { isLinuxResources } from '../../../../backend/contracts/engineResources';
import { isRecord } from '../../../../backend/contracts/record';
import { ddClientRequest } from '../../models/ddClientRequest';
import { formatBytes } from '../Containers/containerMetrics';
import styles from './Metrics.module.css';

function Resource({ title, read }: { title: string; read: (signal: AbortSignal) => Promise<ReactNode> }) {
  const [value, setValue] = useState<ReactNode>();
  useEffect(() => {
    const controller = new AbortController();
    read(controller.signal).then(result => { if (!controller.signal.aborted) setValue(result); })
      .catch(() => { if (!controller.signal.aborted) setValue(<p role="alert">Could not read {title}.</p>); });
    return () => controller.abort();
  }, [read, title]);
  return <section className={styles.resource}>
    <h2>{title}</h2>
    {value ?? <p role="status">Loading…</p>}
  </section>;
}

async function storage(signal: AbortSignal) {
  const result = await ddClientRequest('/api/docker/system/data-capacity', 'GET', {}, {}, signal);
  if (!isRecord(result)) throw new Error();
  if (result.capacity === null) return <p>Capacity is unavailable without a qualified local data volume.</p>;
  if (!isDataCapacity(result.capacity)) throw new Error();
  const value = result.capacity;
  return <p>{formatBytes(value.available, true)} available of {formatBytes(value.total, true)}.
    {' '}{formatBytes(value.used, true)} used across this filesystem, including other applications.
    {' '}{formatBytes(value.reserved, true)} reserved.</p>;
}

async function system(signal: AbortSignal) {
  const result = await ddClientRequest('/api/docker/system/resources', 'GET', {}, {}, signal);
  if (!isRecord(result)) throw new Error();
  if (result.resources === null) return <p>Linux Engine measurements are unavailable.</p>;
  if (!isLinuxResources(result.resources)) throw new Error();
  const vm = result.resources;
  const bytes = (n: number | null) => formatBytes(n === null ? null : String(n), true);
  return <dl>
    <dt>Logical CPUs</dt><dd>{vm.cpuCount}</dd>
    <dt>Memory available / total</dt><dd>{bytes(vm.memoryAvailable)} / {bytes(vm.memoryTotal)}</dd>
    <dt>Swap free / total</dt><dd>{bytes(vm.swapFree)} / {bytes(vm.swapTotal)}</dd>
    <dt>One-minute load average</dt><dd>{vm.load1 ?? 'Unavailable'}</dd>
    <dt>Uptime</dt><dd>{vm.uptimeSeconds === null ? 'Unavailable' : Math.floor(vm.uptimeSeconds / 60).toLocaleString() + ' min'}</dd>
  </dl>;
}

export default function SystemResources() {
  return <div className={styles.resources}>
    <Resource title="Docker Engine Linux environment" read={system} />
    <Resource title="Docketeer data filesystem" read={storage} />
  </div>;
}
