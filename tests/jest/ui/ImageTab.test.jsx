import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import Alert from '../../../ui/src/components/Alert/Alert';
import Images from '../../../ui/src/components/Images/Images';
import { fetchImages, receivedScan, deleteImage } from '../../../ui/src/reducers/imageReducer';
import { renderDocketeer, desktopRequest } from '../support/ui-fixture';

function showImage(image) {
  return renderDocketeer(<Images />, {
    images: { imagesList: [image], isSaved: false, timeStamp: '', totalVul: 0 },
  });
}
const image = { ID: 'image-id', Repository: 'worker', Tag: 'v1', ScanName: 'worker:v1' };

const provenance = {
  engine:'osv', version:'2.7.1', source:'Google OSV API', configuration:'osv-2.7.1-artifact-js-ruby-dotnet-online-v1',
  image:'sha256:'+'a'.repeat(64), archiveIdentity:'sha256:'+'b'.repeat(64),discoveredAt:41, platform:'linux/amd64', completedAt:42, coverage:'discovered-package-versions',
  completeness:'queried', freshness:'unknown', discovered:1, queried:1, skipped:0, extractionWarnings:false,
};
function startScan() { fireEvent.click(screen.getByRole('button',{name:'Scan all images'})); }

test('pending scan resolves into the severity count for the selected image', async () => {
  let finish;
  const request = desktopRequest(() => new Promise(resolve => { finish = resolve; }));
  const { store } = showImage(image);
  expect(screen.getByText('worker')).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
  startScan();
  expect(screen.queryByText(/OSV package matches/)).toBeNull();
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({
    method: 'POST', url: '/api/docker/image/scan', data: expect.objectContaining({ scanName: image.ScanName, imageId: image.ID,disclosure:'osv-package-metadata' }),
  })));
  await act(async () => finish({ scanId:'rev1', provenance, vulnerabilites: { High: 2 }, everything: [], timeStamp: 'fixture', saved: true }));
  expect(screen.getByText('OSV package matches (2)')).toBeTruthy();
  expect(store.getState().images.isSaved).toBe(true);
});

test('already populated image displays results without another scan', () => {
  const request = desktopRequest();
  showImage({ ...image, Vulnerabilities: { Low: 3 } });
  expect(screen.getByText('OSV package matches (3)')).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
});

test('an untagged image is scanned by Docker ID', async () => {
  const request = desktopRequest(() => new Promise(() => {}));
  showImage({ ID: 'abcdef123456', Repository: '<none>', Tag: '<none>', ScanName: '<none>:<none>' });
  startScan();
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({
    method: 'POST', url: '/api/docker/image/scan', data: expect.objectContaining({ scanName: 'abcdef123456', imageId: 'abcdef123456' }),
  })));
});

test('scan queue reports every state and retries a failed image after waiting images', async () => {
  const scans = Array.from({ length: 6 }, () => Promise.withResolvers());
  let next = 0;
  const request = desktopRequest(() => scans[next++].promise);
  const imagesList = Array.from({ length: 5 }, (_, i) => ({
    ...image, ID: String(i), Repository: 'worker-' + i, ScanName: 'worker-' + i + ':v1',
  }));
  renderDocketeer(<Images />, { images: { imagesList, isSaved: false, timeStamp: '' } });
  const result = { scanId: 'rev', provenance, vulnerabilites: {}, everything: [], timeStamp: 'fixture', saved: false };
  const progress = screen.getByRole('progressbar', { name: 'Scan progress' });
  expect(screen.getAllByText('Waiting')).toHaveLength(5);
  startScan();
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(screen.getByRole('heading', { name: 'Scan progress (worker-0:v1, worker-1:v1)' })).toBeTruthy();
  await act(async () => scans[0].resolve(result));
  await act(async () => scans[1].reject(new Error('Scan unavailable')));
  expect(screen.getByText('1 waiting · 2 scanning · 1 finished · 1 failed')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Scan progress (worker-2:v1, worker-3:v1)' })).toBeTruthy();
  expect(progress.value).toBe(2);
  for (const state of ['Finished', 'Failed', 'Waiting']) expect(screen.getByText(state)).toBeTruthy();
  expect(screen.getAllByText('Scanning')).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Critical 0 vulnerabilities' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Retry scan' }));
  expect(screen.getByText('2 waiting · 2 scanning · 1 finished · 0 failed')).toBeTruthy();
  await act(async () => scans[2].resolve(result));
  await act(async () => scans[3].resolve(result));
  expect(request.mock.calls.map(([call]) => call.data.imageId)).toEqual(['0', '1', '2', '3', '4', '1']);
  await act(async () => Promise.all(scans.slice(4).map(scan => scan.resolve(result))));
  expect(screen.getAllByText('Finished')).toHaveLength(5);
  expect(screen.getByRole('heading', { name: 'Scan progress' })).toBeTruthy();
  expect(progress.value).toBe(5);
});

test('a failed durable save never announces success or saves twice while pending', async () => {
  const write = Promise.withResolvers();
  const request = desktopRequest(() => write.promise);
  const { store } = renderDocketeer(<><Images /><Alert /></>, {
    images: { imagesList: [{ ...image, Vulnerabilities: { Low: 1 } }], timeStamp: 'fixture', isSaved: false },
  });
  const button = screen.getByRole('button', { name: 'Save scan' });
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(request).toHaveBeenCalled());
  expect(screen.queryByText('Scan saved.')).toBeNull();
  await act(async () => write.reject(new Error('write failed')));
  expect(await screen.findByText(/Could not confirm that the scan was saved/)).toBeTruthy();
  expect(store.getState().images.isSaved).toBe(false);
  expect(request).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
  expect(button.disabled).toBe(false);
});

test('a zero-match scan displays its package match count without a coverage disclosure', () => {
  showImage({...image,Vulnerabilities:{},provenance});
  expect(screen.getByText('OSV package matches (0)')).toBeTruthy();
  expect(screen.queryByText(/Scan coverage/)).toBeNull();
});

test.each([
  ['metadata refresh', 'rev1', true],
  ['same cached scan', 'rev1', true],
  ['completed rescan', 'rev1', false],
  ['removed image', 'rev1', false],
])('a delayed save acknowledges only the submitted batch after %s (original revision %s)', async (change, scanId, expected) => {
  const write = Promise.withResolvers();
  const request = desktopRequest(({ url }) => {
    if (url === '/api/docker/image/savescan') return write.promise;
    if (url === '/api/docker/image') return [{ ...image, Containers: '0' }];
    throw new Error('Unexpected request');
  });
  const { store } = showImage({ ...image, Containers: '1', scanId, provenance, Vulnerabilities: { Low: 1 } });
  fireEvent.click(screen.getByRole('button', { name: 'Save scan' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({ url: '/api/docker/image/savescan' })));
  await act(async () => { await store.dispatch(fetchImages('prune')).unwrap(); });
  expect(store.getState().images.imagesList[0].Containers).toBe('0');
  expect(store.getState().images.imagesList[0].provenance).toEqual(provenance);
  if (change === 'removed image') {
    act(() => { store.dispatch(deleteImage(image.ID)); });
  } else if (change === 'completed rescan' || change === 'same cached scan') {
    act(() => { store.dispatch(receivedScan({
      id: image.ID, scanName: image.ScanName,
      result: { scanId: change === 'completed rescan' && scanId ? 'rev2' : scanId, everything: [],
        vulnerabilites: { Low: 1 }, timeStamp: 'fixture', saved: false },
    })); });
  }
  await act(async () => write.resolve({ saved: true }));
  expect(store.getState().images.isSaved).toBe(expected);
  expect(request).toHaveBeenCalledTimes(2);
});

test('a scan completed after unmount cannot publish stale results', async () => {
  const scan = Promise.withResolvers();
  const request = desktopRequest(() => scan.promise);
  const { store, unmount } = showImage(image);
  startScan();
  await waitFor(() => expect(request).toHaveBeenCalled());
  unmount();
  await act(async () => scan.resolve({ scanId:'rev1', provenance, vulnerabilites: { High: 2 }, everything: [], timeStamp: 'stale', saved: true }));
  expect(store.getState().images.timeStamp).toBe('');
  expect(store.getState().images.imagesList[0].Vulnerabilities).toBeUndefined();
});

test('two untagged scans completing out of order retain their Docker identities', async () => {
  const scans = [Promise.withResolvers(), Promise.withResolvers()];
  const rows = ['a', 'b'].map(ID => ({ ID, Repository: '<none>', Tag: '<none>', ScanName: '<none>:<none>' }));
  const request = desktopRequest(({ data }) => scans[data.scanName === 'a' ? 0 : 1].promise);
  const { store } = renderDocketeer(<Images />, {
    images: { imagesList: rows, isSaved: false, timeStamp: '' },
  });
  startScan();
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  const result = count => ({ scanId:'rev1',provenance,everything: [], vulnerabilites: { High: count }, timeStamp: 'fixture', saved: false });
  await act(async () => scans[1].resolve(result(2)));
  await act(async () => scans[0].resolve(result(1)));
  expect(store.getState().images.imagesList.map(row => row.Vulnerabilities)).toEqual([{ High: 1 }, { High: 2 }]);
});

test('severity details stay with their image and dismiss from the modal backdrop', async () => {
  const high = { Package: 'worker-lib', Severity: 'High', 'Vulnerability ID': 'fixture-high' };
  const low = { Package: 'other-lib', Severity: 'Low', 'Vulnerability ID': 'fixture-low' };
  desktopRequest(async () => ({ scanId:'rev1', provenance, everything: [high, low], vulnerabilites: { High: 1, Low: 1 },
    timeStamp: 'now', saved: false }));
  const view = showImage(image);
  startScan();
  await screen.findByText('OSV package matches (2)');
  fireEvent.click(screen.getByRole('button', { name: 'High 1 vulnerabilities' }));
  expect(screen.getByText('Top packages · high severity')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  expect(await screen.findByRole('cell', { name: 'fixture-high' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Low 1' }));
  expect(screen.getByRole('cell', { name: 'fixture-low' })).toBeTruthy();
  const dialog = screen.getByRole('dialog', { name: 'Vulnerability table' });
  const backdrop = dialog.parentElement.querySelector('[aria-hidden="true"]');
  fireEvent.click(backdrop);
  expect(screen.queryByRole('table')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'High 1 vulnerabilities' }));
  expect(screen.queryByText('Top packages · high severity')).toBeNull();
  view.unmount();
  fireEvent.mouseDown(document.body);
  expect(screen.queryByRole('table')).toBeNull();
});

test('changing the image page preserves running scans and one batch scans every page', async () => {
  const first = Promise.withResolvers();
  const result = { scanId: 'rev', provenance, vulnerabilites: {}, everything: [], timeStamp: 'fixture', saved: false };
  const request = desktopRequest(({ url, data }) => {
    if (url.endsWith('/scan')) return Number(data.imageId) < 2 ? first.promise : Promise.resolve(result);
    return Promise.resolve({});
  });
  const imagesList = Array.from({ length: 25 }, (_, i) => ({
    ...image, ID: String(i), Repository: `worker-${i}`, ScanName: `worker-${i}:v1`,
  }));
  renderDocketeer(<Images />, { images: { imagesList, isSaved: false, timeStamp: '' } });
  expect(screen.getAllByRole('article')).toHaveLength(24);
  expect(screen.queryByRole('article', { name: 'worker-24:v1' })).toBeNull();
  expect(request).not.toHaveBeenCalled();
  startScan();
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  const next = screen.getByRole('button', { name: 'Next' });
  next.focus();
  fireEvent.click(next);
  expect(document.activeElement).toBe(next);
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.getByRole('article', { name: 'worker-24:v1' })).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(2);
  await act(async () => first.resolve(result));
  await screen.findByText('0 waiting · 0 scanning · 25 finished · 0 failed');
  expect(request.mock.calls.map(([call]) => call.data.imageId)).toEqual(imagesList.map(row => row.ID));
});

test('a settled mixed batch saves findings and identifies the failed images separately', async () => {
  const request = desktopRequest(({ url }) => {
    if (url.endsWith('/savescan')) return Promise.resolve({ saved: true });
    return Promise.reject(new Error('Scan failed'));
  });
  const failed = { ...image, ID: 'other-id', ScanName: 'other:v1' };
  renderDocketeer(<Images />, { images: {
    imagesList: [{ ...image, Vulnerabilities: {}, provenance, scanId: 'rev1' }, failed],
    isSaved: false, timeStamp: 'fixture',
  } });
  const save = screen.getByRole('button', { name: 'Save scan' });
  expect(save.disabled).toBe(true);
  startScan();
  await waitFor(() => expect(save.disabled).toBe(false));
  fireEvent.click(save);
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({
    url: '/api/docker/image/savescan', data: expect.objectContaining({
      imagesList: [expect.objectContaining({ ID: image.ID, Vulnerabilities: {} })],
      failedImages: [{ ID: failed.ID, ScanName: failed.ScanName, reason: 'Scan failed' }],
    }),
  })));
});

test('batch retry requests only failed images and preserves completed scans', async () => {
  const imagesList = ['one','two','three'].map(ID => ({...image,ID,ScanName:ID+':v1'}));
  const tried = new Set();
  const request = desktopRequest(async ({data}) => {
    if (data.imageId !== 'one' && !tried.has(data.imageId)) {
      tried.add(data.imageId);
      throw new Error('Scan unavailable');
    }
    return {scanId:'rev',provenance,vulnerabilites:{},everything:[],timeStamp:'fixture',saved:false};
  });
  renderDocketeer(<Images />, {images:{imagesList,isSaved:false,timeStamp:''}});
  startScan();
  fireEvent.click(await screen.findByRole('button',{name:'Retry failed (2)'}));
  await screen.findByText('0 waiting · 0 scanning · 3 finished · 0 failed');
  expect(request.mock.calls.map(([call]) => call.data.imageId)).toEqual(['one','two','three','two','three']);
});
