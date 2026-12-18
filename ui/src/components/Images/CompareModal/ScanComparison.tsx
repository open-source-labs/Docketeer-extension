import { useEffect, useRef, useState, type RefObject } from 'react';
import { isRecord } from '../../../../../backend/contracts/record';
import { isOsvProvenance } from '../../../../../backend/contracts/osv';
import { validFinding, type ScanFinding } from '../../../../../backend/contracts/scan';
import { ddClientRequest } from '../../../models/ddClientRequest';
import { imageScanTarget, type HistoryScan } from '../../../models/docker/ImageService';
import styles from './CompareModal.module.css';

type Entry = { scope: string; findings: Map<string, ScanFinding> } | string;

function indexImages(record: unknown) {
  if (!isRecord(record) || record.kind !== 'vulnerability.osv.v1' || !Array.isArray(record.imagesList) ||
      (record.failedImages !== undefined && !Array.isArray(record.failedImages))) throw new Error('Invalid scan');
  const images = new Map<string, Entry>();
  function add(image: unknown, failed: boolean) {
    if (!isRecord(image) || typeof image.ID !== 'string') throw new Error('Invalid image');
    const name = imageScanTarget(typeof image.ScanName === 'string' ? image.ScanName : undefined, image.ID);
    const p = image.provenance;
    let entry: Entry = 'Incomplete findings';
    if (images.has(name)) entry = 'Ambiguous image name';
    else if (failed) entry = 'Scan failed';
    else if (isOsvProvenance(p)) {
      if (p.completeness !== 'queried') entry = p.completeness === 'partial' ? 'Partial coverage' : 'Unsupported image';
      else if (Array.isArray(image.findings) && image.findings.every(validFinding) &&
          image.findings.every(f => f.Package && f.Ecosystem && f['Vulnerability ID'])) {
        entry = { scope: JSON.stringify([p.configuration, p.platform]), findings: new Map(image.findings.map(f =>
          [JSON.stringify([f.Ecosystem, f.Package, f['Vulnerability ID']]), f])) };
      }
    }
    images.set(name, entry);
  }
  record.imagesList.forEach(image => add(image, false));
  record.failedImages?.forEach(image => add(image, true));
  return images;
}

export function compareScans(before: unknown, after: unknown) {
  return compareIndexes(indexImages(before), indexImages(after));
}

type ScanIndex = ReturnType<typeof indexImages>;

function compareIndexes(a: ScanIndex, b: ScanIndex) {
  const changes: {image:string; finding:ScanFinding; change:string}[] = [];
  const skipped: {image:string; reason:string}[] = [];
  for (const image of Array.from(new Set([...a.keys(), ...b.keys()])).sort()) {
    const left = a.get(image), right = b.get(image);
    if (!left || !right || typeof left === 'string' || typeof right === 'string' || left.scope !== right.scope) {
      skipped.push({image, reason: typeof left === 'string' ? left : typeof right === 'string' ? right :
        !left || !right ? 'Missing from one scan' : 'Platform or scanner configuration changed'});
      continue;
    }
    for (const [id, finding] of right.findings) if (!left.findings.has(id)) changes.push({image, finding, change:'Appeared'});
    for (const [id, finding] of left.findings) if (!right.findings.has(id)) changes.push({image, finding, change:'Cleared'});
  }
  return {changes, skipped};
}

function ComparisonResult({ from, to, indexes }: {
  from: string;
  to: string;
  indexes: RefObject<Map<string, ScanIndex>>;
}) {
  const [result, setResult] = useState<ReturnType<typeof compareScans>>();
  const [error, setError] = useState(false);
  const [limit, setLimit] = useState(50);
  useEffect(() => {
    const c = new AbortController();
    async function readIndex(id: string) {
      const cached = indexes.current.get(id);
      if (cached) return cached;
      const url = '/api/docker/image/history/osv/' + encodeURIComponent(id.slice('record:'.length));
      const record = await ddClientRequest(url, 'GET', {}, {}, c.signal);
      c.signal.throwIfAborted();
      return indexImages(record);
    }
    Promise.all([readIndex(from), readIndex(to)]).then(([a, b]) => {
      if (c.signal.aborted) return;
      indexes.current = new Map([[from, a], [to, b]]);
      setResult(compareIndexes(a, b));
    }).catch(() => { if (!c.signal.aborted) setError(true); });
    return () => c.abort();
  }, [from, to, indexes]);
  if (error) return <p role="alert">Could not load the saved findings.</p>;
  if (!result) return <p role="status">Loading findings…</p>;
  const {changes, skipped} = result;
  const groups = new Map<string, typeof changes>();
  for (const row of changes.slice(0,limit)) {
    const group = groups.get(row.image);
    if (group) group.push(row);
    else groups.set(row.image, [row]);
  }
  return <><p role="status">{changes.length} changed package–advisory pairs · {skipped.length} images excluded</p>
    {changes.length > 0 && <div role="region" aria-label="Changed findings" tabIndex={0}><table>
      <thead><tr><th scope="col">Package</th><th scope="col">Advisory</th><th scope="col">Change</th></tr></thead>
      {Array.from(groups, ([image, rows]) => <tbody key={image}>
        <tr className={styles.imageGroup}><th scope="rowgroup" colSpan={3}>{image}</th></tr>
        {rows.map(({finding,change},i) => <tr key={i}>
          <th scope="row">{finding.Ecosystem} · {finding.Package}</th>
          <td>{finding['Vulnerability ID']}</td><td>{change}</td></tr>)}
      </tbody>)}
    </table>{limit < changes.length && <button className={styles.action} onClick={() => setLimit(n => n + 50)}>Show more findings</button>}</div>}
    {skipped.length > 0 && <ul>{skipped.map(({image,reason}) => <li key={image}>{image} · {reason}</li>)}</ul>}</>;
}

export default function ScanComparison({history}:{history:HistoryScan[]}) {
  const indexes = useRef(new Map<string, ScanIndex>());
  const [open,setOpen] = useState(false);
  const [from,setFrom] = useState(history[history.length-2]!.id);
  const [to,setTo] = useState(history[history.length-1]!.id);
  const times = new Set<string>(), duplicateTimes = new Set<string>();
  for (const scan of history) { if (times.has(scan.timeStamp)) duplicateTimes.add(scan.timeStamp); times.add(scan.timeStamp); }
  return <section className={styles.results}><button className={styles.action} aria-expanded={open}
    onClick={() => setOpen(v => !v)}>Compare saved findings</button>
    {open && <><div className={styles.pickers}>{(['From','To'] as const).map(label => <label key={label}>{label}
      <select value={label === 'From' ? from : to} onChange={e => (label === 'From' ? setFrom : setTo)(e.target.value)}>
        {history.map(scan => <option key={scan.id} value={scan.id}>{scan.timeStamp}{duplicateTimes.has(scan.timeStamp) && " · " + scan.id.slice(7,15)}</option>)}</select></label>)}</div>
      {from === to ? <p>Select two different scans.</p> : <ComparisonResult key={JSON.stringify([from, to])} from={from} to={to} indexes={indexes}/>}</>}</section>;
}
