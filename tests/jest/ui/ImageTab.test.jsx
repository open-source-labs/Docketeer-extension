import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import Alert from '../../../ui/src/components/Alert/Alert';
import Images from '../../../ui/src/components/Images/Images';
import { renderDocketeer, desktopRequest } from '../support/ui-fixture';

function mockInventory(request, rows) {
  request.mockResolvedValueOnce(rows.map(({ ID, Repository, Tag, ScanName }) => ({ ID, Repository, Tag, ScanName })));
}

function scansSent(request) {
  return request.mock.calls.filter(([call]) => call.url === '/api/docker/image/scan').map(([call]) => call.data.imageId);
}

function showImage(image, request) {
  mockInventory(request, [image]);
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
async function startScan() {
  const button = screen.getByRole('button', { name: 'Scan all images' });
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
}

test('pending scan resolves into the severity count for the selected image', async () => {
  let finish;
  const request = desktopRequest(() => new Promise(resolve => { finish = resolve; }));
  const { store } = showImage(image, request);
  expect(screen.getByText('worker')).toBeTruthy();
  const disclosure = screen.getByText(/Online scans send package names, ecosystems and versions to Google OSV.*Private package names/);
  expect(screen.getByRole('button', { name: 'Scan all images' }).getAttribute('aria-describedby')).toBe(disclosure.id);
  expect(screen.getByRole('button', { name: 'Rescan' }).getAttribute('aria-describedby')).toBe(disclosure.id);
  expect(scansSent(request)).toEqual([]);
  await startScan();
  expect(screen.queryByText(/OSV package matches/)).toBeNull();
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({
    method: 'POST', url: '/api/docker/image/scan', data: expect.objectContaining({ scanName: image.ScanName, imageId: image.ID,disclosure:'osv-package-metadata' }),
  })));
  await act(async () => finish({ scanId:'rev1', provenance, vulnerabilites: { High: 2 }, everything: [], timeStamp: 'fixture', saved: true }));
  expect(screen.getByText('OSV package matches (2)')).toBeTruthy();
  expect(store.getState().images.isSaved).toBe(true);
});

test('already populated image displays results without another scan', async () => {
  const request = desktopRequest();
  const { store } = showImage({ ...image, Vulnerabilities: { Low: 3 } }, request);
  expect(screen.getByText('OSV package matches (3)')).toBeTruthy();
  await waitFor(() => expect(store.getState().images.loaded).toBe(true));
  expect(request.mock.calls.map(([call]) => call.url)).toEqual(['/api/docker/image']);
});

test('revisiting Images shows the last inventory immediately and reconciles it on success', async () => {
  const refresh = Promise.withResolvers();
  const previous = { ...image, ID: 'previous', Repository: 'retagged', ScanName: 'retagged:v1' };
  const replacement = { ...previous, ID: 'replacement' };
  const added = { ...image, ID: 'added', Repository: 'new-worker', ScanName: 'new-worker:v1' };
  const request = desktopRequest(() => refresh.promise);
  function Page() {
    const [open, show] = useState(false);
    return <><button onClick={() => show(!open)}>Toggle images</button>{open && <Images />}</>;
  }
  const { store } = renderDocketeer(<Page />, { images: {
    imagesList: [{ ...image, scanId: 'cached', Vulnerabilities: { Low: 3 } },
      { ...previous, scanId: 'old-revision', Vulnerabilities: { High: 4 } }],
    loaded: true, isSaved: true, timeStamp: 'cached',
  } });
  const toggle = screen.getByRole('button', { name: 'Toggle images' });
  fireEvent.click(toggle);
  expect(screen.getByText('OSV package matches (3)')).toBeTruthy();
  expect(screen.getByText('OSV package matches (4)')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Rescan' }).disabled).toBe(true);
  await act(async () => refresh.resolve([replacement, image, added]));
  expect(screen.getByText('new-worker')).toBeTruthy();
  expect(screen.getByText('OSV package matches (3)')).toBeTruthy();
  expect(screen.queryByText('OSV package matches (4)')).toBeNull();
  expect(store.getState().images.isSaved).toBe(false);
  expect(store.getState().images.imagesList[1].scanId).toBe('cached');

  fireEvent.click(toggle);
  request.mockRejectedValueOnce(new Error('Docker unavailable'));
  fireEvent.click(toggle);
  expect((await screen.findByRole('alert')).textContent).toBe('Could not refresh Docker images.');
  expect(screen.getByText('new-worker')).toBeTruthy();
  expect(screen.getByText('OSV package matches (3)')).toBeTruthy();
  expect(request.mock.calls.map(([call]) => call.url)).toEqual(['/api/docker/image', '/api/docker/image']);
});

test('an untagged image is scanned by Docker ID', async () => {
  const request = desktopRequest(() => new Promise(() => {}));
  showImage({ ID: 'abcdef123456', Repository: '<none>', Tag: '<none>', ScanName: '<none>:<none>' }, request);
  await startScan();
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
  mockInventory(request, imagesList);
  renderDocketeer(<Images />, { images: { imagesList, isSaved: false, timeStamp: '' } });
  const result = { scanId: 'rev', provenance, vulnerabilites: {}, everything: [], timeStamp: 'fixture', saved: false };
  const progress = screen.getByRole('progressbar', { name: 'Scan progress' });
  expect(screen.getAllByText('Waiting')).toHaveLength(5);
  await startScan();
  await waitFor(() => expect(scansSent(request)).toHaveLength(2));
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
  expect(scansSent(request)).toEqual(['0', '1', '2', '3', '4', '1']);
  await act(async () => Promise.all(scans.slice(4).map(scan => scan.resolve(result))));
  expect(screen.getAllByText('Finished')).toHaveLength(5);
  expect(screen.getByRole('heading', { name: 'Scan progress' })).toBeTruthy();
  expect(progress.value).toBe(5);
});

test('a failed durable save never announces success or saves twice while pending', async () => {
  const write = Promise.withResolvers();
  const request = desktopRequest(() => write.promise);
  mockInventory(request, [image]);
  const { store } = renderDocketeer(<><Images /><Alert /></>, {
    images: { imagesList: [{ ...image, Vulnerabilities: { Low: 1 } }], timeStamp: 'fixture', isSaved: false },
  });
  const button = screen.getByRole('button', { name: 'Save scan' });
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({ url: '/api/docker/image/savescan' })));
  expect(screen.queryByText('Scan saved.')).toBeNull();
  await act(async () => write.reject(new Error('write failed')));
  expect(await screen.findByText(/Could not confirm that the scan was saved/)).toBeTruthy();
  expect(store.getState().images.isSaved).toBe(false);
  expect(request.mock.calls.filter(([call]) => call.url.endsWith('/savescan'))).toHaveLength(1);
  expect(fetch).not.toHaveBeenCalled();
  expect(button.disabled).toBe(false);
});

test('an entirely queried zero-match scan displays its package match count', async () => {
  const { store } = showImage({...image,Vulnerabilities:{},provenance}, desktopRequest());
  expect(screen.getByText('OSV package matches (0)')).toBeTruthy();
  expect(screen.queryByText(/Scan coverage/)).toBeNull();
  await waitFor(() => expect(store.getState().images.loaded).toBe(true));
});

test('unsupported package discovery does not report zero vulnerabilities', async () => {
  const { store } = showImage({ ...image, Vulnerabilities: {}, provenance: {
    ...provenance, completeness: 'unsupported', queried: 0, skipped: 1,
  } }, desktopRequest());
  await waitFor(() => expect(store.getState().images.loaded).toBe(true));
  expect(screen.getByText('Unsupported')).toBeTruthy();
  expect(screen.getByText(/No package versions were queried/)).toBeTruthy();
  expect(screen.queryByText('OSV package matches (0)')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Critical 0 vulnerabilities' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Show severity chart' }).disabled).toBe(true);
  expect(screen.getByRole('button', { name: 'Save scan' }).disabled).toBe(false);
  expect(screen.getByRole('button', { name: 'Rescan' }).disabled).toBe(false);
});

test('partial coverage retains reported matches and flags missing packages and discovery warnings', async () => {
  const { store } = showImage({ ...image, Vulnerabilities: { High: 1 }, provenance: {
    ...provenance, completeness: 'partial', discovered: 5, queried: 3, skipped: 2, extractionWarnings: true,
  } }, desktopRequest());
  await waitFor(() => expect(store.getState().images.loaded).toBe(true));
  expect(screen.getByText(/Partial coverage · 3 package versions queried · 2 skipped.*warnings/)).toBeTruthy();
  expect(screen.getByText('OSV package matches (1)')).toBeTruthy();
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
  const { store } = showImage({ ...image, Containers: '1', scanId, provenance, Vulnerabilities: { Low: 1 } }, request);
  fireEvent.click(screen.getByRole('button', { name: 'Save scan' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({ url: '/api/docker/image/savescan' })));
  await act(async () => { await store.actions.fetchImages(); });
  expect(store.getState().images.imagesList[0].Containers).toBe('0');
  expect(store.getState().images.imagesList[0].provenance).toEqual(provenance);
  if (change === 'removed image') {
    act(() => { store.actions.deleteImage(image.ID); });
  } else if (change === 'completed rescan' || change === 'same cached scan') {
    act(() => { store.actions.receivedScan({
      id: image.ID, scanName: image.ScanName,
      result: { scanId: change === 'completed rescan' && scanId ? 'rev2' : scanId, everything: [],
        vulnerabilites: { Low: 1 }, timeStamp: 'fixture', saved: false },
    }); });
  }
  await act(async () => write.resolve({ saved: true }));
  expect(store.getState().images.isSaved).toBe(expected);
  expect(request).toHaveBeenCalledTimes(3);
});

test('a scan completed after unmount cannot publish stale results', async () => {
  const scan = Promise.withResolvers();
  const request = desktopRequest(() => scan.promise);
  const { store, unmount } = showImage(image, request);
  await startScan();
  await waitFor(() => expect(scansSent(request)).toHaveLength(1));
  unmount();
  await act(async () => scan.resolve({ scanId:'rev1', provenance, vulnerabilites: { High: 2 }, everything: [], timeStamp: 'stale', saved: true }));
  expect(store.getState().images.timeStamp).toBe('');
  expect(store.getState().images.imagesList[0].Vulnerabilities).toBeUndefined();
});

test('two untagged scans completing out of order retain their Docker identities', async () => {
  const scans = [Promise.withResolvers(), Promise.withResolvers()];
  const rows = ['a', 'b'].map(ID => ({ ID, Repository: '<none>', Tag: '<none>', ScanName: '<none>:<none>' }));
  const request = desktopRequest(({ data }) => scans[data.scanName === 'a' ? 0 : 1].promise);
  mockInventory(request, rows);
  const { store } = renderDocketeer(<Images />, {
    images: { imagesList: rows, isSaved: false, timeStamp: '' },
  });
  await startScan();
  await waitFor(() => expect(scansSent(request)).toHaveLength(2));
  const result = count => ({ scanId:'rev1',provenance,everything: [], vulnerabilites: { High: count }, timeStamp: 'fixture', saved: false });
  await act(async () => scans[1].resolve(result(2)));
  await act(async () => scans[0].resolve(result(1)));
  expect(store.getState().images.imagesList.map(row => row.Vulnerabilities)).toEqual([{ High: 1 }, { High: 2 }]);
});

test('severity details stay with their image when switching dialog views', async () => {
  const high = { Package: 'worker-lib', Severity: 'High', 'Vulnerability ID': 'fixture-high' };
  const low = { Package: 'other-lib', Severity: 'Low', 'Vulnerability ID': 'fixture-low' };
  const request = desktopRequest(async () => ({ scanId:'rev1', provenance, everything: [high, low], vulnerabilites: { High: 1, Low: 1 },
    timeStamp: 'now', saved: false }));
  const view = showImage(image, request);
  await startScan();
  await screen.findByText('OSV package matches (2)');
  fireEvent.click(screen.getByRole('button', { name: 'High 1 vulnerabilities' }));
  expect(screen.getByText('Top packages · high severity')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  expect(await screen.findByRole('cell', { name: 'fixture-high' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Low 1' }));
  expect(screen.getByRole('cell', { name: 'fixture-low' })).toBeTruthy();
  const dialog = screen.getByRole('dialog', { name: 'Vulnerability table' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Show severity chart' }));
  expect(await screen.findByRole('dialog', { name: 'Severity chart' })).toBe(dialog);
  const pie = await within(dialog).findByRole('group', { name: 'Vulnerabilities by severity' });
  const legend = within(dialog).getByRole('button', { name: 'High', exact: true });
  fireEvent.click(legend);
  expect(within(pie).queryByRole('button', { name: 'High 50%' })).toBeNull();
  fireEvent.click(legend);
  fireEvent.keyDown(within(pie).getByRole('button', { name: 'High 50%' }), {key:'Enter'});
  expect(await screen.findByRole('dialog', { name: 'Vulnerability table' })).toBe(dialog);
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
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
  mockInventory(request, imagesList);
  renderDocketeer(<Images />, { images: { imagesList, isSaved: false, timeStamp: '' } });
  expect(screen.getAllByRole('article')).toHaveLength(24);
  expect(screen.queryByRole('article', { name: 'worker-24:v1' })).toBeNull();
  expect(scansSent(request)).toEqual([]);
  await startScan();
  await waitFor(() => expect(scansSent(request)).toHaveLength(2));
  const next = screen.getByRole('button', { name: 'Next' });
  next.focus();
  fireEvent.click(next);
  expect(document.activeElement).toBe(next);
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.getByRole('article', { name: 'worker-24:v1' })).toBeTruthy();
  expect(scansSent(request)).toHaveLength(2);
  await act(async () => first.resolve(result));
  await screen.findByText('0 waiting · 0 scanning · 25 finished · 0 failed');
  expect(scansSent(request)).toEqual(imagesList.map(row => row.ID));
});

test('a settled mixed batch saves findings and identifies the failed images separately', async () => {
  const request = desktopRequest(({ url }) => {
    if (url.endsWith('/savescan')) return Promise.resolve({ saved: true });
    return Promise.reject(new Error('Scan failed'));
  });
  const failed = { ...image, ID: 'other-id', ScanName: 'other:v1' };
  mockInventory(request, [image, failed]);
  renderDocketeer(<Images />, { images: {
    imagesList: [{ ...image, Vulnerabilities: {}, provenance, scanId: 'rev1' }, failed],
    isSaved: false, timeStamp: 'fixture',
  } });
  const save = screen.getByRole('button', { name: 'Save scan' });
  expect(save.disabled).toBe(true);
  await startScan();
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
  mockInventory(request, imagesList);
  renderDocketeer(<Images />, {images:{imagesList,isSaved:false,timeStamp:''}});
  await startScan();
  fireEvent.click(await screen.findByRole('button',{name:'Retry failed (2)'}));
  await screen.findByText('0 waiting · 0 scanning · 3 finished · 0 failed');
  expect(scansSent(request)).toEqual(['one','two','three','two','three']);
});
