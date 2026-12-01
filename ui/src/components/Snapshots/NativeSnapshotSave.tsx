import { useEffect, useRef, useState } from 'react';
import { ddClientRequest } from '../../models/ddClientRequest';
import { isRecord } from '../../../../backend/contracts/record';

import styles from './NativeSnapshotSave.module.css';

export default function NativeSnapshotSave() {
  const [scope,selectScope]=useState('all');
  const pending = useRef<AbortController | null>(null);
  const [busy,setBusy]=useState(false), [message,announce]=useState('');
  useEffect(()=>()=>pending.current?.abort(),[]);
  async function save() {
    if (pending.current) return;
    const controller=new AbortController();
    pending.current=controller; setBusy(true); announce('');
    try {
      const result=await ddClientRequest('/api/docker/monitoring/snapshots','POST',scope==='all'?{}:{scope:'linux-environment'}, {},controller.signal);
      if (!isRecord(result) || typeof result.id!=='string') throw new Error();
      if (!controller.signal.aborted) announce('Native monitoring snapshot saved.');
    } catch {
      if (!controller.signal.aborted) announce('Snapshot could not be confirmed. Check saved snapshots and the latest collection before retrying.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      pending.current=null;
    }
  }
  return <div className={styles.controls}>
    <label className={styles.field} htmlFor="snapshot-scope">
      <span>Snapshot scope</span>
      <select id="snapshot-scope" value={scope} onChange={e => selectScope(e.target.value)}>
        <option value="all">Engine and all running containers</option>
        <option value="linux">Linux environment only</option>
      </select>
    </label>
    <button className={styles.save} type="button" disabled={busy} onClick={save}>
      Save native snapshot
    </button>
    {message && <p className={styles.message} role="status">{message}</p>}
  </div>;
}
