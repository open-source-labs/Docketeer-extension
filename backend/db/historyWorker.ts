import { statSync } from 'node:fs';
import type { InterfaceSample } from '../contracts/interfaceHistory';
import type { LinuxObservation } from '../contracts/linuxHistory';
import type { Observation } from '../contracts/monitoring';
import { openMonitor } from './monitorStore';
import { prepareStoreFile } from './storeFile';
import { dirname, join } from 'node:path';
import { Database } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';

export type HistoryOp = 'ready' | 'saveNative' | 'nativeIndex' | 'nativeRecord' | 'osvSummary' | 'metricBatch' | 'metricSources' | 'metricRange' | 'linuxRange' | 'interfaceSources' | 'close';
export interface HistoryRequest { id: number; op: HistoryOp; args: string[] }

const path: unknown = workerData;
if (typeof path !== 'string' || !parentPort) throw new Error('Missing history worker configuration');
prepareStoreFile(path);
const db = new Database(path, { timeout: 250, allowExtension: false, defensive: true });
db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL');
// Apply schema revisions in one transaction before serving any application request.
// The clean-slate file identity deliberately differs from the 4F migration staging database.
db.exec('BEGIN IMMEDIATE');
try {
  const identity = db.prepare('PRAGMA application_id').get()?.application_id;
  const version = db.prepare('PRAGMA user_version').get()?.user_version;
  const fresh = identity === 0 && version === 0 && !db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get();
  if (!fresh && (identity !== 1146376777 || (version !== 1 && version !== 2))) throw new Error('Unsupported history database');
  if (fresh) {
    db.exec(`CREATE TABLE native_records (
      kind TEXT NOT NULL CHECK(kind IN ('monitoring.snapshot.v1','vulnerability.osv.v1')),
      id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
      captured_ms INTEGER NOT NULL CHECK(captured_ms >= 0),
      payload TEXT NOT NULL CHECK(json_valid(payload) AND json_type(payload)='object'),
      PRIMARY KEY(kind,id)
    ) STRICT;
    CREATE INDEX native_record_dates ON native_records(kind,captured_ms,id);
    PRAGMA application_id=1146376777;`);
  }
  if (version !== 2) {
    db.exec(`CREATE TABLE osv_summaries (
      id TEXT PRIMARY KEY,
      summary TEXT NOT NULL CHECK(json_valid(summary) AND json_type(summary)='object')
    ) STRICT, WITHOUT ROWID;
    PRAGMA user_version=2;`);
  }
  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  throw err;
}
if (db.prepare('PRAGMA journal_mode=WAL').get()?.journal_mode !== 'wal') throw new Error('History requires WAL');
db.exec('PRAGMA wal_autocheckpoint=256; PRAGMA journal_size_limit=4194304');
const walFile = path + '-wal';
const insertRecord = db.prepare('INSERT INTO native_records(kind,id,captured_ms,payload) VALUES(?,?,?,?)');
const projectOsvSummary = `json_object(
  'timeStamp',payload->>'$.timeStamp',
  'comparable',coalesce(json_array_length(payload,'$.failedImages'),0)=0 AND
    (SELECT min(i.value->>'$.provenance.completeness' IS 'queried') FROM jsonb_each(payload,'$.imagesList') i),
  'failedImages',json(coalesce(payload->'$.failedImages','[]')),
  'imagesList',json((SELECT json_group_array(json_object('ScanName',i.value->>'$.ScanName','ID',i.value->>'$.ID',
    'coverage',i.value->>'$.provenance.completeness','Vulnerabilities',json_extract(i.value,'$.Vulnerabilities')))
    FROM jsonb_each(payload,'$.imagesList') i)))`;
const insertOsvSummary = db.prepare(`INSERT INTO osv_summaries(id,summary)
  SELECT id,${projectOsvSummary} FROM native_records WHERE kind='vulnerability.osv.v1' AND id=?`);
// The date index covers the page, and only older rows without a summary read their original payload.
const osvPage = db.prepare(`SELECT r.id AS _id,r.captured_ms,coalesce(s.summary,
    (SELECT ${projectOsvSummary} FROM native_records WHERE kind=r.kind AND id=r.id)) AS summary
  FROM native_records r LEFT JOIN osv_summaries s ON s.id=r.id
  WHERE r.kind='vulnerability.osv.v1' AND (r.captured_ms,r.id)<(?,?)
  ORDER BY r.captured_ms DESC,r.id DESC LIMIT 33`);

function saveNative(args: string[]) {
  if (args[0] !== 'vulnerability.osv.v1') {
    insertRecord.run(...args);
    return;
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    insertRecord.run(...args);
    insertOsvSummary.run(args[1]!);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const metrics = openMonitor(join(dirname(path), 'monitoring.sqlite'));
function execute(op: HistoryOp, args: string[]) {
  // A separate reader can hold a checkpoint open. Bound the next append even
  // when such a reader outlives several automatic checkpoints.
  if (op.startsWith('save') && (statSync(walFile, { throwIfNoEntry: false })?.size ?? 0) >= 64 * 1024 * 1024 &&
    db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy !== 0) throw new Error('History checkpoint busy');
  switch (op) {
  case 'ready': return;
  case 'saveNative':
    return saveNative(args);
  case 'nativeIndex':
    return db.prepare('SELECT id,captured_ms FROM native_records WHERE kind=? AND (captured_ms,id)<(?,?) ORDER BY captured_ms DESC,id DESC LIMIT 65').all(...args);
  case 'osvSummary':
    return osvPage.all(...args);
  case 'nativeRecord':
    return db.prepare('SELECT payload FROM native_records WHERE kind=? AND id=?').get(...args)?.payload;
  case 'metricBatch': {
    const rows = JSON.parse(String(args[0])) as Observation[];
    const environment = JSON.parse(args[2] ?? 'null') as LinuxObservation|null;
    const interfaces = JSON.parse(args[3] ?? '[]') as InterfaceSample[];
    metrics.batch(rows, Number(args[1]),environment,interfaces); return;
  }
  case 'linuxRange': return metrics.linuxRange(String(args[0]),Number(args[1]),Date.now());
  case 'metricRange': return metrics.range(String(args[0]), String(args[1]), Number(args[2]), Date.now());
  case 'interfaceSources': return metrics.sources(Date.now(),true);
  case 'metricSources': return metrics.sources(Date.now());
  case 'close': metrics.close(); db.close(); return;
  }
}

const port = parentPort;
port.on('message', ({ id, op, args }: HistoryRequest) => {
  try {
    port.postMessage({ id, value: execute(op, args) });
  } catch {
    port.postMessage({ id, failed: true });
  }
  if (op === 'close') port.close();
});
