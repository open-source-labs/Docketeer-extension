import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { desktopRequest } from '../support/ui-fixture';
import { ImageService } from '../../../ui/src/models/docker/ImageService';
import { projectScanHistory } from '../../../ui/src/components/Images/CompareModal/scanHistory';
import CompareModal from '../../../ui/src/components/Images/CompareModal/CompareModal';

const stamp = '11/24/2026, 2:15:02 PM';
const history = [
  { comparable:true, _id: 'a', timeStamp: stamp, imagesList: [
    { ID: 'web-id', ScanName: 'web:v1', Vulnerabilities: { Low: 1, High: 2 } },
    { ID: 'web-id', ScanName: 'web:v1', Vulnerabilities: { Critical: 3, High: 4 } },
    { ScanName: '<none>:<none>', ID: 'image1', Vulnerabilities: { Unknown: 2 } },
  ] },
  { comparable:true, _id: 'b', timeStamp: stamp, imagesList: [
    { ID: 'web-id', ScanName: 'web:v1', Vulnerabilities: { Medium: 3 } },
    { ScanName: '<none>:<none>', ID: 'image2', Vulnerabilities: { Low: 1 } },
  ] },
  { comparable:true, _id: 'c', timeStamp: 'last', imagesList: [{ ID: 'untagged', Vulnerabilities:{} },
    { ID:'web-id', ScanName:'web:v1', Vulnerabilities:{Low:0} }] },
];

test('history points, tooltip severities and change cards use the same saved records', async () => {
  desktopRequest(async () => ({ records: history, next: null }));
  const { records } = await ImageService.getHistory(new AbortController().signal);
  const { labels, series, changes } = projectScanHistory(records, new Set());
  expect(labels).toEqual([stamp, stamp, 'last']);
  expect(series.map(({ name, data }) => [name, data])).toEqual([
    ['web:v1', [10, 3, 0]], ['image1', [2, null, null]], ['image2', [null, 1, null]], ['untagged', [null, null, 0]],
  ]);
  expect(changes).toEqual([0, -8, -4]);
  expect(series[0].counts[0]).toEqual({ Low: 1, High: 6, Critical: 3, Medium: 0, Negligible: 0, Unknown: 0 });
  expect(series[0].counts[1].Medium).toBe(3);
  expect(series[0].counts[2].High).toBe(0);
  const filtered = projectScanHistory(records, new Set([records[2].id, records[1].id]));
  expect(filtered.labels).toEqual([stamp, 'last']);
  expect(filtered.changes).toEqual([0, -4]);
  expect(filtered.series[0].data).toEqual([3, 0]);
  expect(projectScanHistory([], new Set())).toEqual({ labels: [], series: [], changes: [] });
});

test('a partially queried batch creates a gap between checked batches, including a measured zero', async () => {
  const partial = {...history[0], _id:'partial', comparable:false};
  desktopRequest(async () => ({ records:[history[0],partial,history[2]], next:null }));
  const {records} = await ImageService.getHistory(new AbortController().signal);
  const chart = projectScanHistory(records, new Set());
  expect(chart.series[0].data).toEqual([10,null,0]);
  expect(chart.changes).toEqual([0,null,null]);
});

test('saved unsupported scans keep the package match count unavailable', async () => {
  desktopRequest(async () => ({ records: [{ comparable: false, _id: 'unsupported', timeStamp: stamp,
    imagesList: [{ ID: 'worker', coverage: 'unsupported', Vulnerabilities: {} }] }], next: null }));
  render(<CompareModal onClose={() => {}} />);
  expect(await screen.findByText(/Package matches unavailable/)).toBeTruthy();
  expect(screen.getByRole('row', { name: 'worker Unsupported —' })).toBeTruthy();
});

test('finished image queries remain chartable across two partial saves', async () => {
  const mixed = history.slice(0,2).map(row => ({ ...row, comparable:false,
    failedImages:[{ID:'missing',reason:'Scanner ran out of memory.'}],
    imagesList:row.imagesList.map(image => ({...image,coverage:'queried'})) }));
  desktopRequest(async () => ({records:mixed,next:null}));
  const {records} = await ImageService.getHistory(new AbortController().signal);
  const chart = projectScanHistory(records,new Set());
  expect(chart.series[0].data).toEqual([10,3]);
  expect(chart.changes).toEqual([null,null]);
  expect(records[0].failedImages[0].reason).toBe('Scanner ran out of memory.');
});

test.each([undefined,{High:'offline'},{Other:0},{Low:-1}])('an invalid severity summary %j is unavailable', async counts => {
  desktopRequest(async () => ({ records:[{...history[0],imagesList:[{ID:'subject',Vulnerabilities:counts}]}], next:null }));
  await expect(ImageService.getHistory(new AbortController().signal)).rejects.toThrow('Invalid history image');
});

test('history modal distinguishes loading, empty history and malformed records', async () => {
  const deferred = Promise.withResolvers();
  const request = desktopRequest(async () => deferred.promise);
  const close = jest.fn();
  const first = render(<CompareModal onClose={close} />);
  expect(screen.getByRole('progressbar')).toBeTruthy();
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  await act(async () => deferred.resolve({ records: [], next: null }));
  expect(await screen.findByText('No saved scans.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Close scan history' }));
  expect(close).toHaveBeenCalledTimes(1);
  first.unmount();
  desktopRequest(async () => [{ timeStamp: stamp, imagesList: null }]);
  render(<CompareModal onClose={close} />);
  expect((await screen.findByRole('alert')).textContent).toBe('Could not load scan history.');
});

test('loading older scans can retry the same cursor and retains the visible page', async () => {
  const latest = { comparable:true, _id: 'b', timeStamp: 'newest', imagesList: [] };
  const oldest = { comparable:true, _id: 'a', timeStamp: 'older', imagesList: [] };
  const request = desktopRequest()
    .mockResolvedValueOnce({ records: [latest], next: 'n2' })
    .mockRejectedValueOnce(new Error('database unavailable'))
    .mockResolvedValueOnce({ records: [oldest], next: null });
  render(<CompareModal onClose={() => {}} />);
  const older = await screen.findByRole('button', { name: 'Load older scans' });
  expect(await screen.findByRole('alert')).toBeTruthy();
  fireEvent.click(older);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Load older scans' })).toBeNull());
  fireEvent.click(screen.getByRole('button', {name:'Older'}));
  expect(screen.getByRole('heading', {name:'older'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button', {name:'Newer'}));
  expect(screen.getByRole('heading', {name:'newest'})).toBeTruthy();
  expect(request.mock.calls.map(([call]) => call.url)).toEqual([
    '/api/docker/image/history/osv/summary',
    '/api/docker/image/history/osv/summary?before=n2',
    '/api/docker/image/history/osv/summary?before=n2',
  ]);
});

test('compares advisory identity across versions and excludes incomplete image pairs', () => {
  const { compareScans } = require('../../../ui/src/components/Images/CompareModal/ScanComparison');
  const id = 'sha256:'+'a'.repeat(64);
  const p = {engine:'osv',version:'2.7.1',source:'Google OSV API',configuration:'osv-2.7.1-fixture',
    image:id,archiveIdentity:id,platform:'linux/amd64',discoveredAt:1,completedAt:2,coverage:'discovered-package-versions',
    completeness:'queried',freshness:'unknown',discovered:1,queried:1,skipped:0,extractionWarnings:false};
  const image = (name, ids, provenance=p, version='1') => ({ID:id,ScanName:name,provenance,findings:ids.map(advisory =>
    ({Package:'lib',Ecosystem:'npm',Severity:'High','Version Installed':version,'Vulnerability ID':advisory}))});
  const batch = (imagesList,failedImages=[]) => ({kind:'vulnerability.osv.v1',imagesList,failedImages});
  const before = ['ok','partial','failed','gone','unsupported'].map(name => image(name,['a','b']));
  const after = [image('ok',['a','c'],p,'2'),image('partial',[],{...p,completeness:'partial',extractionWarnings:true}),
    image('unsupported',[],{...p,completeness:'unsupported',queried:0})];
  const result = compareScans(batch(before),batch(after,[{ID:id,ScanName:'failed'}]));
  expect(result.changes.map(x => [x.change,x.finding['Vulnerability ID']])).toEqual([['Appeared','c'],['Cleared','b']]);
  expect(result.skipped.map(x=>x.image)).toEqual(['failed','gone','partial','unsupported']);
});

test('a missing scan breaks the plotted line and a measured zero remains a point', async () => {
  desktopRequest(async () => ({ records: [history[0], {...history[1], comparable:false}, history[2]], next:null }));
  render(<CompareModal onClose={() => {}} />);
  const plot = await screen.findByRole('img', {name:'Vulnerability counts by saved scan'});
  const trace = plot.querySelector('[data-series]');
  expect(trace.querySelector('path[fill="none"]').getAttribute('d').match(/M/g)).toHaveLength(2);
  expect(trace.querySelector('[data-tip="1"]')).toBeNull();
  expect(trace.querySelector('[data-tip="2"]')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', {name:'web:v1'}));
  expect(screen.getByRole('button', {name:'web:v1'}).getAttribute('aria-pressed')).toBe('false');
});

test('a superseded comparison cannot replace the latest pair or its cached indexes', async () => {
  const ScanComparison = require('../../../ui/src/components/Images/CompareModal/ScanComparison').default;
  const scans = ['c', 'd', 'a', 'b'].map(id => ({ id: 'record:' + id, timeStamp: id }));
  const record = id => ({ kind: 'vulnerability.osv.v1', imagesList: [], failedImages: [{ ID: id }] });
  const pending = Promise.withResolvers();
  const reads = [];
  desktopRequest(({ url }) => {
    const id = url.split('/').pop();
    reads.push(id);
    return id === 'c' && reads.length === 3 ? pending.promise : Promise.resolve(record(id));
  });
  render(<ScanComparison history={scans} />);
  fireEvent.click(screen.getByRole('button', { name: 'Compare saved findings' }));
  expect(await screen.findByText('b · Scan failed')).toBeTruthy();
  const [from, to] = screen.getAllByRole('combobox');
  fireEvent.change(to, { target: { value: 'record:c' } });
  fireEvent.change(from, { target: { value: 'record:d' } });
  expect(await screen.findByText('d · Scan failed')).toBeTruthy();
  await act(async () => pending.resolve(record('stale')));
  expect(screen.queryByText('stale · Scan failed')).toBeNull();
  expect(screen.getByText('c · Scan failed')).toBeTruthy();
  fireEvent.change(from, { target: { value: 'record:a' } });
  expect(await screen.findByText('a · Scan failed')).toBeTruthy();
  expect(reads).toEqual(['a', 'b', 'c', 'd', 'c', 'a']);
});
