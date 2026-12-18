// Run only in the packaged fixture, with the immutable ID and label allocated by its owner.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { engineSession } = require('/backend/dist/controllers/docker/engine');
const [id, label] = process.argv.slice(2);
assert.match(id, /^[a-f0-9]{64}$/);

async function firstRecords(response, required, accept) {
  let buffer = '', size = 0, count = 0;
  try {
    response.setEncoding('utf8');
    for await (const chunk of response) {
      size += Buffer.byteLength(chunk);
      assert.ok(size < 2 ** 20, 'fixture stream exceeded limit');
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\n')) !== -1) {
        if (accept(JSON.parse(buffer.slice(0, end))) && ++count === required) return;
        buffer = buffer.slice(end + 1);
      }
    }
    throw new Error('Fixture stream ended early');
  } finally { response.destroy(); }
}

async function observe(session) {
  const path = '/containers/' + id;
  const detail = JSON.parse(await session.request('GET', path + '/json', [200]));
  assert.equal(detail.Id, id);
  assert.equal(detail.Config.Labels['io.docketeer.fixture'], label);
  assert.equal(detail.State.Running, true);
  const filters = encodeURIComponent(JSON.stringify({ type: ['container'], container: [id], event: ['die', 'start'] }));
  const events = await session.stream('GET', '/events?filters=' + filters, [200]);
  const seen = [];
  const observed = firstRecords(events, 2, record => {
    assert.equal(record.Actor.ID, id);
    seen.push(record.Action);
    return true;
  });
  void observed.catch(() => {});
  await session.request('POST', path + '/stop?t=2', [204]);
  await session.request('POST', path + '/start', [204]);
  await observed;
  assert.deepEqual(new Set(seen), new Set(['die', 'start']));

  const stats = await session.stream('GET', path + '/stats?stream=true', [200]);
  let previous = 0;
  await firstRecords(stats, 2, row => {
    assert.equal(row.id, id);
    const time = Date.parse(row.read);
    assert.ok(time > previous);
    previous = time;
    assert.ok(row.memory_stats.usage > 0);
    return true;
  });
  assert.ok(stats.destroyed && events.destroyed);
}
engineSession(new EventEmitter(), 30000, 51, observe).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
