import { useEffect, useState } from 'react';
import { isRecord } from '../../../../backend/contracts/record';
import { ddClientRequest } from '../../models/ddClientRequest';

const base='/api/docker/image/history/osv';
type Row={id:string;captured_ms:number};
export function useOsvHistory(open: boolean) {
  const [cursor,setCursor]=useState(''),[id,select]=useState('');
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
  return { cursor, setCursor, id, select, rows, older, record, error, loading };
}
