const { readFileSync, existsSync } = require('node:fs');
const { EventEmitter } = require('node:events');
const assert = require('node:assert/strict');
const { listImages, listContainers } = require('/backend/dist/controllers/docker/inventory');
const { inspect } = require('/backend/dist/controllers/docker/engine');
const id = process.argv[2];

async function measure() {
  const owner = () => new EventEmitter();
  const target = await inspect(owner(), 'container', id);
  const listed = (await listContainers(owner(), 'running')).find(c => id.startsWith(c.ID));
  const reference = JSON.parse(process.argv[3]);
  // Network iteration order and daemon status time can differ between the paired requests.
  for (const key of ['ID', 'Names', 'Command', 'Image', 'CreatedAt', 'LocalVolumes', 'Mounts',
    'State']) assert.equal(listed[key], reference[key], key);
  // CLI formats an omitted list size as 0B, and the driver failure sentinel as -1B.
  const expectedSize = listed.Size.startsWith('N/A') ? reference.Size.replace(/^(?:0|-1)B\b/, 'N/A') : reference.Size;
  assert.equal(listed.Size, expectedSize, 'Size');
  assert.equal(listed.Ports.join(', '), reference.Ports, 'Ports');
  // Desktop can add labels to ps that are absent from container inspect.
  // Recent clients render the complete sorted list directly. Older Linux
  // clients return the same entries in Go map order. Values may include commas.
  if (listed.Labels.join(',') !== reference.Labels) {
    const entries = Object.entries(reference.inspectedLabels).map(([key, value]) => key + '=' + value);
    assert.deepEqual(listed.Labels, entries.slice().sort(), 'Labels');
    let text = reference.Labels + ',';
    while (entries.length) {
      const index = entries.findIndex(entry => text.startsWith(entry + ','));
      assert.notEqual(index, -1, 'unexpected host label or value');
      text = text.slice(entries[index].length + 1);
      entries.splice(index, 1);
    }
    assert.equal(text, '');
  }
  assert.deepEqual(listed.Networks.toSorted(), reference.Networks.split(',').sort());
  const images = (await listImages(owner())).filter(image => image.ID === target.Image);
  const cliImages = JSON.parse(process.argv[4]);
  assert.ok(images.length && images.length === cliImages.length);
  for (const image of images) {
    const ref = cliImages.find(row => row.Repository === image.Repository && row.Tag === image.Tag);
    for (const key of ['ID', 'CreatedAt', 'Size', 'Digest', 'Containers', 'SharedSize', 'UniqueSize']) {
      assert.equal(image[key], ref[key], key);
    }
  }
  const times = [];
  let cpu = 0, peak = 0;
  const cgroup = '/sys/fs/cgroup/';
  const v2 = existsSync(cgroup + 'memory.current') && existsSync(cgroup + 'cpu.stat');
  const memory = () => Number(readFileSync(cgroup + 'memory.current', 'utf8'));
  const usec = () => Number(/^usage_usec (\d+)$/m.exec(readFileSync(cgroup + 'cpu.stat', 'utf8'))[1]);
  for (let round = 0; round < 17; round++) {
    const base = v2 ? memory() : 0, begin = v2 ? usec() : 0;
    let high = base;
    const timer = v2 ? setInterval(() => { high = Math.max(high, memory()); }, 5) : undefined;
    const start = performance.now();
    const row = await inspect(new EventEmitter(), 'container', id);
    clearInterval(timer);
    if (v2 && round) {
      cpu += usec() - begin;
      peak = Math.max(peak, high - base, memory() - base);
    }
    if (row.Id !== id) throw new Error('Unexpected comparison identity');
    if (round) times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  if (v2) console.log('16 native requests, cgroup CPU ms', (cpu / 1000).toFixed(2), 'largest sampled memory increase bytes', peak);
  console.log('16 warm native inspections, median ms', ((times[7] + times[8]) / 2).toFixed(2));
}
void measure().catch(error => { console.error(error.message); process.exitCode = 1; });
