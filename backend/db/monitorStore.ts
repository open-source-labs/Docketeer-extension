import { isInterfaceId, type InterfaceSample } from '../contracts/interfaceHistory';
import { linuxSeries } from './linuxSeries';
import type { LinuxObservation } from '../contracts/linuxHistory';
import { prepareStoreFile } from './storeFile';
import { Database } from 'node:sqlite';
import { historyMetrics, isHistoryMetric, type HistoryMetric, type Observation } from '../contracts/monitoring';

const metrics = Object.keys(historyMetrics) as HistoryMetric[];
const hour = 3600000, day = 24 * hour;
// With 4 KiB pages, even a full-size rollback journal plus its headers fits
// beside this 56 MiB store inside 128 MiB. Only this worker opens the store.
const maxPages = 14336;
const weighted = new Set<HistoryMetric>(['cpu', 'rx', 'tx', 'rd', 'wr']);

export function openMonitor(path: string) {
  prepareStoreFile(path);
  const db = new Database(path, {timeout: 100, defensive: true, allowExtension: false});
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-2048');
    const app = db.prepare('PRAGMA application_id').get()?.application_id;
    if (app === 0 && db.prepare('PRAGMA user_version').get()?.user_version === 0 &&
        !db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) {
      db.exec(`PRAGMA page_size=4096; PRAGMA auto_vacuum=INCREMENTAL;
        BEGIN IMMEDIATE;
        CREATE TABLE series(s INTEGER PRIMARY KEY,id TEXT NOT NULL,name TEXT NOT NULL,started TEXT NOT NULL,segment TEXT NOT NULL,
          seen INTEGER NOT NULL,UNIQUE(id,started,segment)) STRICT;
        CREATE INDEX recent ON series(id,seen);
        CREATE TABLE raw(s INTEGER,t INTEGER,elapsed INTEGER,${metrics.map(k => k+' REAL').join(',')},PRIMARY KEY(s,t)) WITHOUT ROWID;
        CREATE INDEX raw_time ON raw(t,s);
        CREATE TABLE hourly(s INTEGER,t INTEGER,${metrics.map(k => k+'_sum REAL NOT NULL,'+k+'_w INTEGER NOT NULL,'+k+'_n INTEGER NOT NULL').join(',')},
          PRIMARY KEY(s,t)) WITHOUT ROWID;
        CREATE INDEX hourly_time ON hourly(t,s);
        PRAGMA application_id=1146375501; PRAGMA user_version=2; COMMIT;`);
    }
    if (db.prepare('PRAGMA application_id').get()?.application_id !== 1146375501 || ![1,2].includes(Number(db.prepare('PRAGMA user_version').get()?.user_version)) ||
        db.prepare('PRAGMA page_size').get()?.page_size !== 4096 || db.prepare('PRAGMA journal_mode=DELETE').get()?.journal_mode !== 'delete' ||
        db.prepare('PRAGMA max_page_count='+maxPages).get()?.max_page_count !== maxPages) throw new Error('Unsupported metric store');
    db.exec('PRAGMA synchronous=FULL');
    if (db.prepare('PRAGMA user_version').get()?.user_version === 1) {
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const key of ['rss','memoryLimit','swapBytes']) {
          db.exec('ALTER TABLE raw ADD COLUMN '+key+' REAL');
          for (const [suffix,type] of [['_sum','REAL'],['_w','INTEGER'],['_n','INTEGER']]) {
            db.exec('ALTER TABLE hourly ADD COLUMN '+key+suffix+' '+type+' NOT NULL DEFAULT 0');
          }
        }
        db.exec('PRAGMA user_version=2; COMMIT');
      } catch (error) {db.exec('ROLLBACK');throw error;}
    }
    const linux=linuxSeries(db);
    const series = db.prepare(`INSERT INTO series(id,name,started,segment,seen) VALUES(?,?,?,?,?)
      ON CONFLICT(id,started,segment) DO UPDATE SET seen=excluded.seen,name=excluded.name RETURNING s`);
    const raw = db.prepare('INSERT INTO raw(s,t,elapsed,'+metrics.join(',')+') VALUES('+Array(3+metrics.length).fill('?').join(',')+')');
    const cols = metrics.flatMap(k => [k+'_sum',k+'_w',k+'_n']);
    const roll = db.prepare('INSERT INTO hourly(s,t,'+cols.join(',')+') VALUES('+Array(2+cols.length).fill('?').join(',')+
      ') ON CONFLICT(s,t) DO UPDATE SET '+cols.map(k=>k+'='+k+'+excluded.'+k).join(','));
    const prune = (table: 'raw' | 'hourly', cutoff: number, limit: number) => db.prepare(
      `DELETE FROM ${table} WHERE (t,s) IN (SELECT t,s FROM ${table} WHERE t<? ORDER BY t LIMIT ?)`).run(cutoff,limit);
    function batch(rows: Observation[], now: number, environment:LinuxObservation|null=null, interfaces:InterfaceSample[]=[]) {
      if (rows.length > 100 || interfaces.length>64 || !Number.isSafeInteger(now)) throw new Error('Invalid observation batch');
      db.exec('BEGIN IMMEDIATE');
      try {
        // An installation can resume after a long pause. Expire bounded chunks;
        // range queries also enforce their own time boundaries during catch-up.
        prune('raw',now-day,1200); prune('hourly',now-30*day,1200);
        const pressure=Number(db.prepare('PRAGMA page_count').get()?.page_count) - Number(db.prepare('PRAGMA freelist_count').get()?.freelist_count) > maxPages-768;
        linux.batch(environment,now,pressure);
        if (pressure) {
          prune('hourly',Number.MAX_SAFE_INTEGER,4096);
          prune('raw',Number.MAX_SAFE_INTEGER,1024);
        }
        db.exec('DELETE FROM series WHERE s IN (SELECT s FROM series WHERE NOT EXISTS(SELECT 1 FROM hourly WHERE hourly.s=series.s) AND NOT EXISTS(SELECT 1 FROM raw WHERE raw.s=series.s) LIMIT 256)');
        const links=interfaces.map(link=>({
          ...link,started:'interface-v1',values:{cpu:null,memory:null,working:null,pids:null,rd:null,wr:null,rss:null,
            memoryLimit:null,swapBytes:null,rx:link.rx,tx:link.tx},
        }));
        for (const r of [...rows,...links]) {
          const s = series.get(r.id,r.name,r.started,r.segment,r.time)?.s;
          if (typeof s !== 'number') throw new Error('Invalid series');
          raw.run(s,r.time,r.elapsed,...metrics.map(k=>r.values[k]));
          const totals = metrics.flatMap(k => {
            const v = r.values[k], w = v === null ? 0 : weighted.has(k) ? r.elapsed : 1;
            return [(v ?? 0)*w,w,w > 0 ? 1 : 0];
          });
          roll.run(s,Math.floor(r.time/hour)*hour,...totals);
        }
        db.exec('COMMIT');
      } catch (err) { db.exec('ROLLBACK'); throw err; }
    }
    function range(id: string, key: string, hours: number, until: number) {
      if ((!/^[a-f0-9]{64}$/.test(id) && !(isInterfaceId(id) && (key==='rx' || key==='tx'))) || !isHistoryMetric(key) || ![1,24,168,720].includes(hours) || !Number.isSafeInteger(until)) throw new Error('Invalid range');
      const coarse = hours > 24, step = hours === 1 ? 60000 : hours === 24 ? 600000 : hours === 168 ? hour : 3*hour;
      const table = coarse ? 'hourly' : 'raw', w = weighted.has(key) ? 'elapsed' : '1';
      const avg = coarse ? `sum(${key}_sum)/nullif(sum(${key}_w),0)`
        : `sum(${key}*${w})/nullif(sum(CASE WHEN ${key} IS NOT NULL THEN ${w} END),0)`;
      const n = coarse ? `sum(${key}_n)` : `count(${key})`;
      const start = until-hours*hour;
      const points = db.prepare(`SELECT CAST(t/? AS INTEGER)*? AS t,series.s AS segment,${avg} AS v,${n} AS n FROM ${table}
        JOIN series ON series.s=${table}.s WHERE series.id=? AND t BETWEEN ? AND ? GROUP BY series.s,CAST(t/? AS INTEGER)
        ORDER BY t DESC,segment DESC LIMIT 513`).all(step,step,id,coarse ? Math.ceil(start/hour)*hour : start,coarse ? Math.floor(until/hour)*hour-1 : until,step);
      return {points:points.slice(0,512).reverse(),step,partial:points.length > 512};
    }
    function sources(until: number, interfaces=false) {
      return db.prepare("SELECT id,name,max(seen) AS seen FROM series WHERE seen BETWEEN ? AND ? AND (id GLOB 'if-*')=? GROUP BY id ORDER BY seen DESC,id LIMIT 512").all(until-30*day,until,Number(interfaces));
    }
    return {batch,range,sources,linuxRange:linux.range,close:()=>db.close()};
  } catch (err) { db.close(); throw err; }
}
