// Exercise the compiled worker under an independent reader that prevents WAL reuse.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Database } = require('node:sqlite');
const { HistoryClient } = require('../../backend/dist/db/historyClient');

async function verifyScanPages(dir) {
  fs.mkdirSync(dir, { mode: 0o700 });
  const path = join(dir, 'history.sqlite');
  fs.writeFileSync(path, '', {mode: 0o600});
  const legacy = new Database(path);
  legacy.exec(`CREATE TABLE native_records (
    kind TEXT NOT NULL CHECK(kind IN ('monitoring.snapshot.v1','vulnerability.osv.v1')),
    id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
    captured_ms INTEGER NOT NULL CHECK(captured_ms >= 0),
    payload TEXT NOT NULL CHECK(json_valid(payload) AND json_type(payload)='object'),
    PRIMARY KEY(kind,id)
  ) STRICT;
  CREATE INDEX native_record_dates ON native_records(kind,captured_ms,id);
  PRAGMA application_id=1146376777; PRAGMA user_version=1;`);
  const insertLegacy = legacy.prepare('INSERT INTO native_records VALUES(?,?,?,?)');
  process.env.DOCKETEER_DATA_DIR = dir;
  const kind = 'vulnerability.osv.v1';
  const queried = { ID: 'sha256:' + 'a'.repeat(64), ScanName: 'fixture', Vulnerabilities: { HIGH: 1 },
    provenance: { completeness: 'queried' }, findings: [{ detail: 'full report only' }] };
  const failedImages = [{ ID: 'failed-id', ScanName: 'failed alias', reason: 'fixture timeout' }];
  const entries = Array.from({ length: 35 }, (_, i) => {
    const imagesList = [queried];
    if (i === 31) imagesList[0] = { ...queried, Vulnerabilities: {}, findings: [] };
    if (i === 32) imagesList.push({ ...queried, ScanName: 'other alias', provenance: { completeness: 'partial' } });
    if (i === 33) imagesList[0] = { ...queried, provenance: { completeness: 'unsupported' } };
    if (i === 34) imagesList.length = 0;
    return [String(i).padStart(2, '0'), { timeStamp: 'same', imagesList, failedImages: i === 29 || i === 30 ? failedImages : undefined }];
  });
  entries.forEach(([id, payload], i) => {
    if (i % 2 === 0) insertLegacy.run(kind, id, 1, JSON.stringify(payload));
  });
  legacy.close();
  const history = require('../../backend/dist/db/history');
  let inspect;
  try {
    await history.openHistory();
    inspect = new Database(path);
    assert.equal(inspect.prepare('PRAGMA user_version').get().user_version, 2);
    const countSummaries = inspect.prepare('SELECT count(*) AS n FROM osv_summaries');
    assert.equal(countSummaries.get().n, 0);
    for (const [id, payload] of entries.filter((_, i) => i % 2 === 1)) {
      await history.saveNative(kind, id, 1, payload);
    }
    await history.saveNative('monitoring.snapshot.v1', 'other-kind', 2, {});
    assert.equal(countSummaries.get().n, 17);
    assert.ok(!inspect.prepare("SELECT summary FROM osv_summaries WHERE id='29'").get().summary.includes('full report only'));

    inspect.exec(`CREATE TRIGGER fail_summary BEFORE INSERT ON osv_summaries WHEN NEW.id='blocked'
      BEGIN SELECT raise(ABORT,'fixture summary failure'); END;`);
    await assert.rejects(history.saveNative(kind, 'blocked', 2, entries[0][1]));
    assert.equal(await history.nativeRecord(kind, 'blocked'), undefined);

    const first = await history.onlineScanSummary();
    assert.equal(first.records.length, 32);
    assert.equal(first.next, '1/03');
    assert.deepEqual(first.records.at(-4), { _id: '31', timeStamp: 'same', comparable: true,
      failedImages: [], imagesList: [{ ScanName: queried.ScanName, ID: queried.ID, coverage:'queried', Vulnerabilities: {} }] });
    assert.ok(first.records.slice(-3).every(row => !row.comparable));
    assert.deepEqual(first.records.at(-3).imagesList.map(image => image.coverage), ['queried','partial']);
    assert.deepEqual(first.records.at(-3).imagesList.map(image => image.ScanName), ['fixture','other alias']);
    assert.deepEqual(first.records.at(-3).imagesList[0].Vulnerabilities, { HIGH: 1 });
    assert.deepEqual(first.records.slice(-6,-4).map(({comparable,failedImages})=>({comparable,failedImages})),
      [{comparable:false,failedImages},{comparable:false,failedImages}]);
    const second = await history.onlineScanSummary(first.next);
    assert.deepEqual(second.records.map(row => row._id), ['00', '01', '02']);
    assert.equal(second.next, null);
    for (const [id, payload] of entries) {
      assert.equal(await history.nativeRecord(kind, id), JSON.stringify(payload));
    }
    assert.equal(countSummaries.get().n, 17);
  } finally { inspect?.close(); await history.closeHistory(); }
}

async function run() {
  const dir = fs.mkdtempSync(join(tmpdir(), 'docketeer-wal-'));
  const path = join(dir, 'history.sqlite');
  // A future or unrelated database may have an empty schema with a nonzero version.
  const unexpected = join(dir, 'monitoring.sqlite');
  fs.writeFileSync(unexpected, '', {mode:0o600});
  const unknown = new Database(unexpected);
  unknown.exec('PRAGMA user_version=99');
  unknown.close();
  const original = fs.readFileSync(unexpected);
  await assert.rejects(new HistoryClient(path).call('ready'));
  assert.deepEqual(fs.readFileSync(unexpected), original);
  fs.unlinkSync(unexpected);
  let reader, worker;
  try {
    worker = new HistoryClient(path);
    await worker.call('ready');
    reader = new Database(path);
    assert.equal(reader.prepare('PRAGMA application_id').get().application_id, 1146376777);
    assert.equal(reader.prepare('PRAGMA user_version').get().user_version, 2);
    const write = (id, body) => worker.call('saveNative', ['vulnerability.osv.v1', id, '1', body]);
    reader.exec('BEGIN');
    assert.equal(reader.prepare('SELECT count(*) AS n FROM native_records').get().n, 0);
    const payload = JSON.stringify({ timeStamp: 'same', imagesList: [{ Details: 'x'.repeat(4 * 1024 * 1024) }] });
    let count = 0;
    while ((fs.statSync(path + '-wal', { throwIfNoEntry: false })?.size ?? 0) < 64 * 1024 * 1024) {
      assert.ok(count < 24);
      await write('row-' + ++count, payload);
    }
    const size = fs.statSync(path + '-wal').size;
    assert.ok(size < 70 * 1024 * 1024);
    await assert.rejects(write('held', payload));
    assert.equal(fs.statSync(path + '-wal').size, size);
    assert.equal(reader.prepare('SELECT count(*) AS n FROM native_records').get().n, 0);
    reader.exec('COMMIT');
    await write('recovered', payload);
    assert.equal(reader.prepare('SELECT count(*) AS n FROM native_records').get().n, count + 1);
    assert.equal(reader.prepare("SELECT count(*) AS n FROM native_records WHERE id='held'").get().n, 0);
    assert.ok(fs.statSync(path + '-wal').size < 8 * 1024 * 1024);
    await worker.call('close');
    worker = new HistoryClient(path);
    await worker.call('ready');
    assert.equal(await worker.call('nativeRecord',['vulnerability.osv.v1','recovered']), payload);
    await assert.rejects(write('recovered','{}'));
    assert.equal(await worker.call('nativeRecord',['vulnerability.osv.v1','recovered']), payload);
    await verifyScanPages(join(dir, 'chart'));
    console.log(count, 'committed fixture writes before the WAL guard,', size, 'bytes held. Writes resumed after reader release.');
  } finally {
    try { await worker?.call('close'); }
    finally { reader?.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
