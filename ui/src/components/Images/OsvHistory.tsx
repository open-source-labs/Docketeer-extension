import { useRef } from 'react';
import { isRecord } from '../../../../backend/contracts/record';
import { isOsvProvenance } from '../../../../backend/contracts/osv';
import type { useOsvHistory } from './useOsvHistory';
import styles from './OsvHistory.module.css';

export default function OsvHistory({ cursor, setCursor, id, select, rows, older, record, error, loading }: ReturnType<typeof useOsvHistory>) {
  const focusBack = useRef(false);
  const images=isRecord(record) && record.kind==='vulnerability.osv.v1' && Array.isArray(record.imagesList)?record.imagesList:null;
  const failedImages = isRecord(record) && Array.isArray(record.failedImages) ? record.failedImages : [];
  return <div className={styles.content}>
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Loading online scan history…</p>}
    {!id && !loading && !error && <><ul>{rows.map(r=><li key={r.id}><button onClick={()=>{ focusBack.current = true; select(r.id); }}>
      {new Date(r.captured_ms).toLocaleString()} ({r.id.slice(0,8)})</button></li>)}</ul>
      {!rows.length && <p>No saved online scans on this page.</p>}
      {older && <button onClick={()=>setCursor(older)}>Older online scans</button>}
      {cursor && <button onClick={()=>setCursor('')}>Newest online scans</button>}</>}
    {id && <><button ref={button => {
      if (button && focusBack.current) {
        focusBack.current = false;
        button.focus();
      }
    }} onClick={()=>select('')}>Back to online scan history</button>
      {!loading && !error && images && <div className={styles.tableScroll}><table aria-label="OSV package coverage by image"><thead><tr>
        <th scope="col">Image</th><th scope="col">Queried versions</th><th scope="col">Coverage</th></tr></thead><tbody>
        {images.map((img:unknown,i:number)=>isRecord(img) && isOsvProvenance(img.provenance)?
          <tr key={i}><th scope="row">{typeof img.ScanName==='string'?img.ScanName:img.provenance.image}</th><td>{img.provenance.queried}</td>
            <td>{img.provenance.completeness}</td></tr>:null)}
        {failedImages.map((img:unknown,i:number)=>isRecord(img) && typeof img.ID==='string' ?
          <tr key={'failed-'+i}><th scope="row">{typeof img.ScanName==='string'?img.ScanName:img.ID}</th>
            <td>—</td><td>{typeof img.reason === 'string' ? img.reason : 'Scan failed'}</td></tr>:null)}</tbody></table></div>}
      {!loading && !error && !images && record!==undefined && <p>The saved scan has an unrecognized format.</p>}</>}
  </div>;
}
