// Exercise the compiled worker under an independent reader that prevents WAL reuse.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Database } = require('node:sqlite');
const { HistoryClient } = require('../../backend/dist/db/historyClient');

async function verifyScanPages(dir) {
  process.env.DOCKETEER_DATA_DIR = dir;
  const history = require('../../backend/dist/db/history');
  const kind = 'vulnerability.osv.v1';
  const queried = { ID: 'sha256:' + 'a'.repeat(64), ScanName: 'fixture', Vulnerabilities: {},
    provenance: { completeness: 'queried' }, findings: [] };
  try {
    for (let i = 0; i < 35; i++) {
      const imagesList = [queried];
      if (i === 32) imagesList.push({ ...queried, provenance: { completeness: 'partial' } });
      if (i === 33) imagesList[0] = { ...queried, provenance: { completeness: 'unsupported' } };
      if (i === 34) imagesList.length = 0;
      await history.saveNative(kind, String(i).padStart(2, '0'), 1, { timeStamp: 'same', imagesList });
    }
    await history.saveNative('monitoring.snapshot.v1', 'other-kind', 2, {});
    const first = await history.onlineScanSummary();
    assert.equal(first.records.length, 32);
    assert.equal(first.next, '1/03');
    assert.deepEqual(first.records.at(-4), { _id: '31', timeStamp: 'same', comparable: true,
      failedImages: [], imagesList: [{ ScanName: queried.ScanName, ID: queried.ID, coverage:'queried', Vulnerabilities: {} }] });
    assert.ok(first.records.slice(-3).every(row => !row.comparable));
    assert.deepEqual(first.records.at(-3).imagesList.map(image => image.coverage), ['queried','partial']);
    const second = await history.onlineScanSummary(first.next);
    assert.deepEqual(second.records.map(row => row._id), ['00', '01', '02']);
    assert.equal(second.next, null);
    assert.equal(JSON.parse(await history.nativeRecord(kind, '32')).imagesList[1].provenance.completeness, 'partial');
  } finally { await history.closeHistory(); }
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
    assert.equal(reader.prepare('PRAGMA user_version').get().user_version, 1);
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
