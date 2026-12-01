import type { Database } from 'node:sqlite';
import { isLinuxMetric, linuxMetrics, type LinuxMetric, type LinuxObservation } from '../contracts/linuxHistory';

const hour = 3600000, thirtyDays = 720*hour;
const keys = Object.keys(linuxMetrics) as LinuxMetric[];
const rates = new Set(['cpuBusy','readRate','writeRate','ioBusy','netRx','netTx']);

// One Linux environment per local collector. A month fits in 43,200 minute rows.
// Keeping these few gauges together avoids a series per CPU, mount or device.
export function linuxSeries(db: InstanceType<typeof Database>) {
  db.exec(`CREATE TABLE IF NOT EXISTS linux_v1(
    seq INTEGER PRIMARY KEY, t INTEGER NOT NULL, segment TEXT NOT NULL, elapsed INTEGER NOT NULL,
    ${keys.map(k=>k+' REAL').join(',')}) STRICT;
    CREATE INDEX IF NOT EXISTS linux_time ON linux_v1(t)`);
  const append=db.prepare('INSERT INTO linux_v1(t,segment,elapsed,'+keys.join(',')+') VALUES('+Array(keys.length+3).fill('?').join(',')+')');
  const oldest=db.prepare('DELETE FROM linux_v1 WHERE seq IN (SELECT seq FROM linux_v1 ORDER BY seq LIMIT ?)');
  const expire=db.prepare('DELETE FROM linux_v1 WHERE seq IN (SELECT seq FROM linux_v1 WHERE t<? ORDER BY t LIMIT 512)');
  const watermark=db.prepare('SELECT seq FROM linux_v1 ORDER BY seq DESC LIMIT 1 OFFSET 43199');
  const trim=db.prepare('DELETE FROM linux_v1 WHERE seq<?');
  function batch(row:LinuxObservation|null, now:number, pressure:boolean) {
    expire.run(now-thirtyDays);
    if (pressure) oldest.run(240);
    if (!row) return;
    append.run(row.time,row.segment,row.elapsed,...keys.map(k=>row.values[k]));
    // Check physical cardinality regularly even when the clock moves backwards.
    const seq=Number(db.prepare('SELECT last_insert_rowid() AS seq').get()?.seq);
    if (seq%60===0) {
      const floor=watermark.get()?.seq;
      if (typeof floor==='number') trim.run(floor);
    }
  }
  function range(key:string,hours:number,now:number) {
    if (!isLinuxMetric(key) || ![1,24,168,720].includes(hours)) throw new Error('Invalid Linux history query');
    const step = hours===1 ? 60000 : hours===24 ? 600000 : hours===168 ? hour : 3*hour;
    const weight=rates.has(key)?'elapsed':'1';
    const rows=db.prepare(`SELECT CAST(t/? AS INTEGER)*? AS t, segment, sum(${key}*${weight}) /
      nullif(sum(CASE WHEN ${key} IS NOT NULL THEN ${weight} END),0) AS v,count(${key}) AS n FROM linux_v1
      WHERE t BETWEEN ? AND ? GROUP BY segment,CAST(t/? AS INTEGER) ORDER BY t DESC,max(seq) DESC LIMIT 513`)
      .all(step,step,now-hours*hour,now,step);
    // The wire point segments are opaque ordinal numbers within a single query.
    const segments=new Map<string,number>();
    const points=rows.slice(0,512).reverse().map(row=>{
      const label=String(row.segment);
      if (!segments.has(label)) segments.set(label,segments.size+1);
      return {...row,segment:segments.get(label)};
    });
    return {points,step,partial:rows.length>512};
  }
  return {batch,range};
}
