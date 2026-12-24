import { act, fireEvent, render, screen, within } from '@testing-library/react';
import SystemResources from '../../../ui/src/components/Metrics/SystemResources';
import LayerComparison from '../../../ui/src/components/Metrics/LayerComparison';
import { desktopRequest } from '../support/ui-fixture';

test('data volume capacity is visible on load and identifies shared filesystem usage', async () => {
  const request = desktopRequest(async () => ({ capacity: { total: '2048', used: '1024', available: '768', reserved: '256' } }));
  render(<SystemResources />);
  expect(await screen.findByText(/768B available of 2KiB/)).toBeTruthy();
  expect(screen.getByText(/including other applications/)).toBeTruthy();
  expect(request.mock.calls.map(([options]) => options.url)).toEqual(['/api/docker/system/resources', '/api/docker/system/data-capacity']);
});

test('layer comparison measures only a selected identity and distinguishes unknown from zero', async () => {
  const ids = ['a'.repeat(64), 'b'.repeat(64)];
  const request = desktopRequest(async ({url}) => {
    if (url.endsWith('/identities')) return ids.map((id, i) => ({id, name: 'worker'+i}));
    const id = url.split('/').at(-2);
    return {metric:'docker.container.writable_layer_bytes.v1', id, bytes: id===ids[0]?'0':null, observedAt:'2026-01-01T00:00:00Z'};
  });
  render(<LayerComparison />);
  expect(screen.getByRole('heading', { name: 'Writable layer size' })).toBeTruthy();
  await screen.findByRole('option',{name:/worker0/});
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button',{name:'Measure'}));
  await screen.findByText('0B');
  fireEvent.change(screen.getByLabelText('Container'),{target:{value:ids[1]}});
  fireEvent.click(screen.getByRole('button',{name:'Measure'}));
  expect(await screen.findByText('Unavailable')).toBeTruthy();
  expect(screen.getByText('0B')).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(3);
});

test('native snapshot save requires acknowledgement and never sends legacy snapshot fields', async () => {
  const {default: Save} = require('../../../ui/src/components/Snapshots/NativeSnapshotSave');
  const request = desktopRequest(async () => ({id:'fixture'}));
  render(<Save />);
  fireEvent.click(screen.getByRole('button',{name:'Save native snapshot'}));
  expect(await screen.findByText('Native monitoring snapshot saved.')).toBeTruthy();
  expect(request.mock.calls[0][0]).toMatchObject({url:'/api/docker/monitoring/snapshots',method:'POST',data:{}});
});

test('native snapshot comparisons retain identity, source, missing samples and measured zero', async () => {
  const { default: NativeSnapshots } = require('../../../ui/src/components/Snapshots/Snapshots');
  const entries = ['first-id', 'second-id'].map(id => ({ id, captured_ms: 1700000000000 }));
  const base = '/api/docker/monitoring/snapshots';
  const request = desktopRequest(async ({ url }) => url === base ? { rows: entries, more: null } : {
    kind: 'monitoring.snapshot.v1',
    vm: { cpuCount: 4, memoryTotal: 4096, memoryAvailable: 2048, swapTotal: 0, swapFree: 0, load1: null, uptimeSeconds: 60 },
    collection: { completedAt: 1700000000000, rows: [
      { id: 'a'.repeat(64), name: 'busy', values: { cpu: 0 } },
      { id: 'b'.repeat(64), name: 'sleeping', values: { cpu: null } },
    ] },
  });
  render(<NativeSnapshots />);
  const table = await screen.findByRole('table', { name: 'Container CPU (% of one CPU)' });
  expect(within(table).getAllByRole('cell', { name: '0' })).toHaveLength(3);
  expect(within(table).getAllByRole('cell', { name: 'Unavailable' })).toHaveLength(2);
  expect(screen.getByLabelText('First snapshot').value).toBe('second-id');
  expect(screen.getByLabelText('Second snapshot').value).toBe('first-id');
  expect(request.mock.calls.map(([options]) => options.url)).toEqual([base, base + '/second-id', base + '/first-id']);
});

test('older snapshots can retry a failed page without losing the selected record', async () => {
  const { default: Snapshots } = require('../../../ui/src/components/Snapshots/Snapshots');
  const base = '/api/docker/monitoring/snapshots';
  let attempts = 0;
  desktopRequest(async ({url}) => {
    if (url === base) return {rows:[{id:'recent', captured_ms:2}], more:'2/recent'};
    if (url === base + '?before=2%2Frecent') {
      if (++attempts === 1) throw new Error('offline');
      return {rows:[{id:'older', captured_ms:1}], more:null};
    }
    return {kind:'monitoring.snapshot.v1', collection:{completedAt:2,rows:[]},
      vm:{cpuCount:1,memoryTotal:4096,memoryAvailable:2048,swapTotal:0,swapFree:0,load1:null,uptimeSeconds:1}};
  });
  render(<Snapshots />);
  const button = await screen.findByRole('button', {name:'Older snapshots'});
  fireEvent.click(button);
  await screen.findByText('The snapshot index could not be loaded.');
  fireEvent.click(button);
  const first = screen.getByLabelText('First snapshot');
  await within(first).findByRole('option',{name:/older/});
  expect(first.value).toBe('recent');
  expect(screen.queryByText('Older snapshots')).toBeNull();
});

test('history keeps the same source when recent resources reorder or expire', async () => {
  const {default: HistoryChart} = require('../../../ui/src/components/Metrics/HistoryChart');
  const a = {id:'a'.repeat(64),name:'alpha'}, b = {id:'b'.repeat(64),name:'beta'};
  let containers = [a,b];
  desktopRequest(async ({url}) => url.endsWith('/monitoring')
    ? {state:'current',alerts:null,observed:2,running:2,lastSweep:1000,interfaces:[],
      interfacesObserved:0,interfacesEligible:0,containers}
    : {step:60000,partial:false,points:[]});
  render(<HistoryChart />);
  const selected = await screen.findByLabelText('Container');
  expect(selected.value).toBe(a.id);
  containers = [b,a];
  await act(async () => { fireEvent(document,new Event('visibilitychange')); });
  expect(selected.value).toBe(a.id);
  fireEvent.change(selected,{target:{value:b.id}});
  containers = [a];
  await act(async () => { fireEvent(document,new Event('visibilitychange')); });
  expect(selected.value).toBe(b.id);
  expect(selected.selectedOptions[0].textContent).toMatch(/Unavailable/);
});

test('resource history retains readings after a failed refresh and clears the warning on recovery', async () => {
  const {default:HistoryChart} = require('../../../ui/src/components/Metrics/HistoryChart');
  const summary = {state:'current',alerts:null,observed:1,running:1,lastSweep:1000,interfaces:[],
    interfacesObserved:0,interfacesEligible:0,containers:[{id:'a'.repeat(64),name:'worker'}]};
  let value=73;
  desktopRequest(async ({url}) => {
    if (url.endsWith('/monitoring')) return summary;
    if (!value) throw new Error('Offline');
    return {step:60,partial:false,points:[{t:1000,segment:1,n:1,v:value}]};
  });
  render(<HistoryChart />);
  await screen.findByRole('cell',{name:'73'});
  value=0;
  fireEvent(document,new Event('visibilitychange'));
  expect(await screen.findByText(/Refresh failed. Last updated/)).toBeTruthy();
  expect(screen.getByRole('cell',{name:'73'})).toBeTruthy();
  value=74;
  fireEvent(document,new Event('visibilitychange'));
  await screen.findByRole('cell',{name:'74'});
  expect(screen.queryByText(/Refresh failed/)).toBeNull();
});

test('resource history sends only range requests when filters change and ignores superseded results', async () => {
  const {default:HistoryChart} = require('../../../ui/src/components/Metrics/HistoryChart');
  const worker = 'a'.repeat(64), other = 'b'.repeat(64);
  const summary = {state:'current',alerts:null,observed:2,running:2,lastSweep:1000,interfaces:[],
    interfacesObserved:0,interfacesEligible:0,containers:[{id:worker,name:'worker'},{id:other,name:'other'}]};
  const measurements = v => ({step:60,partial:false,points:[{t:1000,segment:1,n:1,v}]});
  let finishFirstRange;
  const firstRange = new Promise(resolve => { finishFirstRange = resolve; });
  const base = '/api/docker/monitoring';
  const request = desktopRequest(async ({url}) => {
    if (url === base) return summary;
    if (url.includes(worker) && url.endsWith('hours=24')) return firstRange;
    return measurements(url.includes(other) ? 37 : 13);
  });
  render(<HistoryChart />);
  await screen.findByRole('cell',{name:'13'});
  fireEvent.change(screen.getByLabelText('Time range'),{target:{value:'24'}});
  expect(screen.getByText('Loading measurements…')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Container'),{target:{value:other}});
  expect(await screen.findByRole('cell',{name:'37'})).toBeTruthy();
  await act(async () => { finishFirstRange(measurements(55)); });
  expect(screen.queryByRole('cell',{name:'55'})).toBeNull();
  expect(request.mock.calls.map(([options])=>options.url)).toEqual([base,
    `${base}/${worker}?metric=cpu&hours=1`, `${base}/${worker}?metric=cpu&hours=24`,
    `${base}/${other}?metric=cpu&hours=24`]);
});

test('resource history pauses both polls while hidden and refreshes ranges when status is unavailable', async () => {
  const {default:HistoryChart} = require('../../../ui/src/components/Metrics/HistoryChart');
  const id = 'a'.repeat(64);
  const alerts = {time:1000,email:false,readings:{cpu:null,memory:null,disk:51,health:null}};
  const summary = {state:'current',alerts,observed:1,running:1,lastSweep:1000,interfaces:[],
    interfacesObserved:0,interfacesEligible:0,containers:[{id,name:'worker'}]};
  let value = 13, statusAvailable = true;
  const request = desktopRequest(async ({url}) => {
    if (url.endsWith('/monitoring')) {
      if (!statusAvailable) throw new Error('Offline');
      return summary;
    }
    return {step:60,partial:false,points:[{t:1000,segment:1,n:1,v:value}]};
  });
  jest.useFakeTimers();
  const hidden = jest.spyOn(document,'hidden','get').mockReturnValue(false);
  try {
    render(<HistoryChart />);
    await screen.findByRole('cell',{name:'13'});
    expect(screen.getByText('Within threshold')).toBeTruthy();
    hidden.mockReturnValue(true);
    fireEvent(document,new Event('visibilitychange'));
    await act(async () => { await jest.advanceTimersByTimeAsync(120_000); });
    expect(request).toHaveBeenCalledTimes(2);

    hidden.mockReturnValue(false);
    statusAvailable = false;
    value = 21;
    fireEvent(document,new Event('visibilitychange'));
    await screen.findByRole('cell',{name:'21'});
    expect(screen.getByText('Collection status could not be refreshed.')).toBeTruthy();
    expect(screen.queryByText('Within threshold')).toBeNull();
    expect(screen.getByText('current')).toBeTruthy();

    statusAvailable = true;
    value = 34;
    await act(async () => { await jest.advanceTimersByTimeAsync(60_000); });
    expect(screen.getByRole('cell',{name:'34'})).toBeTruthy();
    expect(screen.getByText('Within threshold')).toBeTruthy();
    expect(screen.queryByText('Collection status could not be refreshed.')).toBeNull();
    expect(request).toHaveBeenCalledTimes(6);
  } finally {
    hidden.mockRestore();
    jest.useRealTimers();
  }
});

test('container ranking switches metrics, skips missing samples, and opens the selected history', () => {
  const {default:TopContainers} = require('../../../ui/src/components/Metrics/TopContainers');
  const inspect = jest.fn();
  const readings = [null,0,8,2,5,11,4].map((cpu,i)=>({id:String(i),name:'worker-'+i,cpu,memory:i===6?null:i}));
  render(<TopContainers readings={readings} time={1000} state="partial" inspect={inspect} />);
  const rows = () => screen.getAllByRole('listitem').map(item => within(item).getByRole('button'));
  expect(rows().map(b=>b.querySelector('span').textContent)).toEqual(['worker-5','worker-2','worker-4','worker-6','worker-3']);
  fireEvent.click(screen.getByRole('button',{name:'Memory'}));
  expect(rows().map(b=>b.querySelector('span').textContent)).toEqual(['worker-5','worker-4','worker-3','worker-2','worker-1']);
  fireEvent.click(rows()[0]);
  expect(inspect).toHaveBeenCalledWith('5','memory');
});
