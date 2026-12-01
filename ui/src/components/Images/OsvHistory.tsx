import { useEffect, useState } from 'react';
import { isRecord } from '../../../../backend/contracts/record';
import { isOsvProvenance } from '../../../../backend/contracts/osv';
import { ddClientRequest } from '../../models/ddClientRequest';

import styles from './OsvHistory.module.css';

const base='/api/docker/image/history/osv';
type Row={id:string;captured_ms:number};
export default function OsvHistory() {
  const [open,setOpen]=useState(false),[cursor,setCursor]=useState(''),[id,select]=useState('');
  const [rows,setRows]=useState<Row[]>([]),[older,setOlder]=useState(''),[record,setRecord]=useState<unknown>();
  const [error,setError]=useState(''),[loaded,setLoaded]=useState('');
  const key=id?'record/'+id:'page/'+cursor,loading=open && loaded!==key;
  useEffect(()=>{
    if (!open) return;
    const c=new AbortController();
    ddClientRequest(id?base+'/'+encodeURIComponent(id):base+(cursor?'?before='+encodeURIComponent(cursor):''),'GET',{},{},c.signal)
      .then(result=>{
        if (c.signal.aborted) return;
        setError('');
        if (id) {setRecord(result);return;}
        if (!isRecord(result) || !Array.isArray(result.rows) || !result.rows.every(r=>isRecord(r) && typeof r.id==='string' && typeof r.captured_ms==='number') ||
            (result.more!==null && typeof result.more!=='string')) throw new Error();
        setRows(result.rows as Row[]); setOlder(result.more??'');
      }).catch(()=>{if (!c.signal.aborted) setError('Online scan history could not be loaded.');})
      .finally(()=>{if (!c.signal.aborted) setLoaded(key);});
    return ()=>c.abort();
  },[open,cursor,id,key]);
  const images=isRecord(record) && record.kind==='vulnerability.osv.v1' && Array.isArray(record.imagesList)?record.imagesList:null;
  const failedImages = isRecord(record) && Array.isArray(record.failedImages) ? record.failedImages : [];
  return <details className={styles.history} onToggle={event=>setOpen(event.currentTarget.open)}><summary>Saved online OSV scans</summary>
    <div className={styles.content}>
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Loading online scan history…</p>}
    {!id && !loading && !error && <><ul>{rows.map(r=><li key={r.id}><button onClick={()=>select(r.id)}>
      {new Date(r.captured_ms).toLocaleString()} ({r.id.slice(0,8)})</button></li>)}</ul>
      {!rows.length && <p>No saved online scans on this page.</p>}
      {older && <button onClick={()=>setCursor(older)}>Older online scans</button>}
      {cursor && <button onClick={()=>setCursor('')}>Newest online scans</button>}</>}
    {id && <><button onClick={()=>select('')}>Back to online scan history</button>
      {!loading && !error && images && <div className={styles.tableScroll}><table aria-label="OSV package coverage by image"><thead><tr>
        <th scope="col">Image</th><th scope="col">Queried versions</th><th scope="col">Coverage</th></tr></thead><tbody>
        {images.map((img:unknown,i:number)=>isRecord(img) && isOsvProvenance(img.provenance)?
          <tr key={i}><th scope="row">{typeof img.ScanName==='string'?img.ScanName:img.provenance.image}</th><td>{img.provenance.queried}</td>
            <td>{img.provenance.completeness}</td></tr>:null)}
        {failedImages.map((img:unknown,i:number)=>isRecord(img) && typeof img.ID==='string' ?
          <tr key={'failed-'+i}><th scope="row">{typeof img.ScanName==='string'?img.ScanName:img.ID}</th>
            <td>—</td><td>{typeof img.reason === 'string' ? img.reason : 'Scan failed'}</td></tr>:null)}</tbody></table></div>}
      {!loading && !error && !images && record!==undefined && <p>The saved scan has an unrecognized format.</p>}</>}
    </div>
  </details>;
}
