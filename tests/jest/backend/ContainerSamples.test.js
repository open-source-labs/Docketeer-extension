const { projectSample } = require('../../../backend/controllers/docker/containerSample');
const id = 'a'.repeat(64);
const started = '2026-11-01T05:00:00Z';
function raw() {
  return { id, preread: '2026-11-01T06:00:00Z', read: '2026-11-01T06:00:01Z',
    cpu_stats: { online_cpus: 2, cpu_usage: { total_usage: 2 }, system_cpu_usage: '90071992547409931' },
    precpu_stats: { online_cpus: 2, cpu_usage: { total_usage: 1 }, system_cpu_usage: '90071992547409921' },
    memory_stats: { usage: 900, limit: 1000, stats: { inactive_file: 100 } },
    networks: { eth0: { rx_bytes: 0, tx_bytes: 50 } },
    blkio_stats: { io_service_bytes_recursive: [{ op: 'Read', value: 0 }] } };
}
const bytes = (record) => Buffer.from(JSON.stringify(record).replace(/"(900719925474099\d+)"/g, '$1'));

test('CPU deltas use original 64-bit counters and distinguish measured zero from absence', () => {
  expect(projectSample(bytes(raw()), id, started)).toMatchObject({ cpuPercent: 20, workingSet: '800', memory: '900',
    limit: '1000', rx: '0', tx: '50', readBytes: '0', writeBytes: null, pids: null });
  const row = raw();
  row.cpu_stats.cpu_usage.total_usage = 0;
  delete row.memory_stats.stats;
  expect(projectSample(bytes(row), id, started)).toMatchObject({ cpuPercent: null, workingSet: null });
});

test('counter intervals cannot cross an execution boundary, stale interval or clock reversal', () => {
  const row = raw();
  expect(projectSample(bytes(row), id, row.read).cpuPercent).toBeNull();
  expect(projectSample(bytes(row), id, '2026-11-02T05:00:00Z')).toBeNull();
  row.preread = '2026-11-01T06:00:00.000000001Z';
  expect(projectSample(bytes(row), id, '2026-11-01T06:00:00.000000002Z').cpuPercent).toBeNull();
  row.preread = '2026-11-01T06:00:03Z';
  expect(projectSample(bytes(row), id, started).cpuPercent).toBeNull();
  row.preread = started;
  expect(projectSample(bytes(row), id, started).cpuPercent).toBeNull();
  expect(() => projectSample(bytes(row), 'b'.repeat(64), started)).toThrow('identity');
});

test('one-shot live reads show memory immediately and use CPU counters from the same execution', async () => {
  const engine = require('../../../backend/controllers/docker/engine');
  const { readSample } = require('../../../backend/controllers/docker/containerSample');
  const session = jest.spyOn(engine, 'engineSession');
  const source = 'b'.repeat(64);
  let execution = started;
  const row = raw();
  delete row.id;
  delete row.precpu_stats;
  const request = jest.fn(async (_method, path) => {
    if (path === '/containers/' + source + '/stats?stream=false&one-shot=true') return bytes(row);
    if (path === '/containers/' + source + '/json') return bytes({ Id: source, State: { Running: true, StartedAt: execution } });
    throw new Error('unexpected Engine request');
  });
  session.mockImplementation((_owner, _timeout, _version, action) => action({ request }));
  try {
    expect(await readSample({}, source)).toMatchObject({ id: source, workingSet: '800', cpuPercent: null });
    row.read = '2026-11-01T06:00:02Z';
    row.cpu_stats.cpu_usage.total_usage += 1;
    row.cpu_stats.system_cpu_usage = '90071992547409941';
    expect((await readSample({}, source)).cpuPercent).toBe(20);
    execution = row.read;
    row.read = '2026-11-01T06:00:03Z';
    expect((await readSample({}, source)).cpuPercent).toBeNull();
  } finally { session.mockRestore(); }
});
