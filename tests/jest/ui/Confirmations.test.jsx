import ContainersPage from '../../../ui/src/components/Containers/Containers';
import { StrictMode } from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import Alert from '../../../ui/src/components/Alert/Alert';
import Containers from '../../../ui/src/components/Containers/Containers';
import Images from '../../../ui/src/components/Images/Images';
import { CurrentPath, useHashPath } from '../../../ui/src/navigation';
import SharedLayout from '../../../ui/src/components/SharedLayout/SharedLayout';
import { renderDocketeer, desktopRequest } from '../support/ui-fixture';

const worker = { ID: 'abc', Names: 'worker', Image: 'worker:latest' };
const containers = { stoppedList: [worker], runningList: [], runningStatus: 'ready', stoppedStatus: 'ready' };
const image = { ID: 'def', Repository: 'demo/worker', Tag: 'v2', ScanName: 'demo/worker:v2', Vulnerabilities: { Low: 1 } };

beforeEach(() => { window.scrollTo = jest.fn(); });

test('prompt data survives JSON round trips, and background notices do not consume the decision', () => {
  const request = desktopRequest();
  const { store } = renderDocketeer(<StrictMode><Containers /><Alert /></StrictMode>, { containers });
  const trigger = screen.getByRole('button', { name: 'Remove' });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole('dialog', { name: /remove worker/ });
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));
  const decision = store.getState().confirmations.prompt;
  expect(JSON.parse(JSON.stringify(store.getState()))).toEqual(store.getState());
  expect(JSON.parse(JSON.stringify(decision))).toEqual(decision);
  act(() => { store.actions.createAlert('A background read finished.', 5, 'info'); });
  expect(screen.getByRole('dialog')).toBe(dialog);
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('status').textContent).toMatch(/remove worker has been cancelled/);
  expect(document.activeElement).toBe(trigger);
  expect(request).not.toHaveBeenCalled();
});

test('confirmed removal is single-use through refresh and a late inventory cannot restore it after a read failure', async () => {
  const oldRead = Promise.withResolvers();
  const removal = Promise.withResolvers();
  const refresh = Promise.withResolvers();
  const request = desktopRequest(({ method, url }) => {
    if (method === 'DELETE') return removal.promise;
    if (url.endsWith('running?size=0')) return [];
    return request.mock.calls.filter(([args]) => args.url.endsWith('stopped?size=0')).length === 1 ? oldRead.promise : refresh.promise;
  });
  const { store } = renderDocketeer(<><Containers /><Alert /></>, { containers });
  let previous;
  act(() => { previous = store.actions.fetchStoppedContainers(); });
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  const trigger = screen.getByRole('button', { name: 'Remove' });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: 'Remove container' }));
  fireEvent.click(trigger);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('status').textContent).toMatch(/in progress/);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  await act(async () => removal.resolve());
  expect(screen.queryByRole('heading', { name: 'worker' })).toBeNull();
  expect(screen.getByRole('status').textContent).toMatch(/in progress/);
  await act(async () => refresh.reject(new Error('unavailable')));
  expect(screen.getByText('Stopped inventory unavailable.')).toBeTruthy();
  expect(screen.getByRole('status').textContent).toMatch(/Completed.*inventory could not be refreshed/);
  await act(async () => { oldRead.resolve([worker]); await previous; });
  expect(store.getState().containers.stoppedList).toEqual([]);
  expect(store.getState().confirmations.pending).toEqual([]);
  expect(request.mock.calls.filter(([args]) => args.method === 'DELETE')).toHaveLength(1);
});

test('Remove image uses the confirmed identity and waits for Docker', async () => {
  const mutation = Promise.withResolvers();
  const request = desktopRequest(({ method }) => method === 'GET' ? [image] : mutation.promise);
  const { store } = renderDocketeer(<><Images /><Alert /></>, {
    images: { imagesList: [image], loaded: true, isSaved: false, timeStamp: '' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Remove image demo/worker' }));
  const prompt = screen.getByRole('dialog', { name: /remove demo\/worker:v2/ });
  expect(prompt.textContent).toMatch(/def.*all of its local tags/);
  fireEvent.click(screen.getByRole('button', { name: 'Remove image' }));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(request.mock.calls[1][0]).toMatchObject({ method: 'DELETE', url: '/api/docker/image/def' });
  expect(store.getState().images.imagesList).toEqual([image]);
  await act(async () => mutation.resolve());
  expect(screen.getByRole('status').textContent).toMatch(/Completed/);
  expect(store.getState().images.imagesList).toEqual([]);
  expect(request).toHaveBeenCalledTimes(2);
});

test('image removal guidance identifies a container started by ID even after the tag moves', async () => {
  const id = 'sha256:' + 'd'.repeat(64);
  desktopRequest(async ({ method, url }) => {
    if (method === 'DELETE') throw new Error('conflict');
    return url.endsWith('running?size=0') ? [{ ...worker, Image: 'd'.repeat(12), ImageID: id }] :
      [{ ...worker, Names: 'replacement', Image: 'demo/worker:v2', ImageID: 'sha256:' + 'e'.repeat(64) }];
  });
  const { store } = renderDocketeer(<Alert />);
  act(() => store.actions.requestConfirmation({ kind: 'image', action: 'remove', id, repository: 'demo/worker', tag: 'v2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove image' }));
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('Containers referencing this image: worker.');
  expect(alert.textContent).not.toContain('replacement');
});

test.each(['sha256:' + 'd'.repeat(64), 'demo/worker:v2'])('image run confirmation requires a local ID (%s)', async id => {
  const request = desktopRequest(async () => []);
  const { store } = renderDocketeer(<Alert />);
  act(() => store.actions.requestConfirmation({ kind: 'image', action: 'run', id, repository: 'demo/worker', tag: 'v2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start container' }));
  if (id.startsWith('sha256:')) {
    await screen.findByText('Started container worker.');
    expect(request.mock.calls[0][0].data).toEqual({ imageName: id, containerName: 'worker', detached: true });
  } else {
    await screen.findByRole('alert');
    expect(request).not.toHaveBeenCalled();
  }
});

test.each(['Clean up system', 'Close'])('Containers confirms system cleanup (%s)', async choice => {
  const request = desktopRequest(async () => undefined);
  const { store } = renderDocketeer(<><ContainersPage /><Alert /></>);
  expect(screen.queryByRole('dialog')).toBeNull();
  const cleanup = screen.getByRole('button', { name: 'System cleanup…' });
  cleanup.focus();
  fireEvent.click(cleanup);
  expect((await screen.findByRole('dialog')).textContent).toMatch(/dangling images and unused build cache.*preserves volumes/);
  const cancel = screen.getByRole('button', { name: 'Close' });
  expect(document.activeElement).toBe(cancel);
  expect(JSON.parse(JSON.stringify(store.getState()))).toEqual(store.getState());
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: choice }));
  if (choice === 'Close') expect(request).not.toHaveBeenCalled();
  else {
    const resource = 'system';
    await waitFor(() => expect(request.mock.calls).toEqual([[expect.objectContaining({ method: 'DELETE', url: `/api/docker/${resource}/prune` })]]));
    expect(screen.getByText(/Completed request to clean up the system/)).toBeTruthy();
  }
  expect(document.activeElement).toBe(cleanup);
});

test('navigation dismisses an unaccepted operation and a remount does not execute it', async () => {
  const request = desktopRequest(async () => []);
  window.history.replaceState(null, '', '#/first');
  function Fixture() {
    const path = useHashPath();
    return <CurrentPath.Provider value={path}><SharedLayout>
      {path === '/first' ? <Containers /> : <p>Other</p>}
    </SharedLayout></CurrentPath.Provider>;
  }
  const { unmount } = renderDocketeer(<StrictMode><Fixture /></StrictMode>, { containers });
  fireEvent.click(screen.getByRole('button', { name: 'Run' }));
  expect(await screen.findByRole('dialog')).toBeTruthy();
  await act(async () => { window.location.hash = '#/other'; });
  await screen.findByText('Other');
  await act(async () => { window.location.hash = '#/first'; });
  await screen.findByRole('button', { name: 'Run' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(request).not.toHaveBeenCalled();
  unmount();
  window.history.replaceState(null, '', '/');
});

test('a failed running read keeps the operation pending until the stopped read settles', async () => {
  const read = Promise.withResolvers();
  const request = desktopRequest(({ method, url }) => {
    if (method === 'POST') return undefined;
    if (url.endsWith('running?size=0')) throw new Error('unavailable');
    return read.promise;
  });
  const { store } = renderDocketeer(<><Containers /><Alert /></>, { containers });
  const run = screen.getByRole('button', { name: 'Run' });
  fireEvent.click(run);
  fireEvent.click(screen.getByRole('button', { name: 'Start container' }));
  expect(await screen.findByText('Running inventory unavailable.')).toBeTruthy();
  fireEvent.click(run);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('status').textContent).toMatch(/in progress/);
  await act(async () => read.resolve([worker]));
  expect(screen.getByRole('status').textContent).toMatch(/Completed.*inventory could not be refreshed/);
  expect(store.getState().confirmations.pending).toEqual([]);
  expect(request.mock.calls.filter(([args]) => args.method === 'POST')).toHaveLength(1);
});

test('an acknowledged network prune supersedes an in-flight read even before any networks were loaded', async () => {
  const initial = Promise.withResolvers();
  const refresh = Promise.withResolvers();
  let readCount = 0;
  const request = desktopRequest(({ method, url }) => {
    if (method === 'DELETE') return undefined;
    if (url === '/api/docker/network/container') return ++readCount === 1 ? initial.promise : refresh.promise;
    throw new Error('Unrelated inventory');
  });
  const { store } = renderDocketeer(<Alert />);
  let first;
  act(() => {
    first = store.actions.fetchNetworkAndContainer();
    store.actions.requestConfirmation({ kind: 'prune', scope: 'networks' });
  });
  await waitFor(() => expect(readCount).toBe(1));
  fireEvent.click(screen.getByRole('button', { name: 'Prune unused networks' }));
  await waitFor(() => expect(readCount).toBe(2));
  expect(screen.getByRole('status').textContent).toMatch(/in progress/);
  await act(async () => refresh.resolve([]));
  await act(async () => { initial.resolve([{ networkId: 'a'.repeat(64), networkName: 'removed', containers: [] }]); await first; });
  expect(store.getState().networks.networkContainerList).toEqual([]);
  expect(store.getState().confirmations.pending).toEqual([]);
  expect(screen.getByRole('status').textContent).toMatch(/Completed request/);
  expect(request).toHaveBeenCalledTimes(3);
});

test('system prune preserves surviving scans and awaits volume memberships even if another refresh failed', async () => {
  const membership = Promise.withResolvers();
  const scanned = { ...image, scanId: 'survivor' };
  const gone = { ...image, ID: 'dangling', Repository: '<none>', Tag: '<none>' };
  const request = desktopRequest(({ method, url }) => {
    if (method === 'DELETE') return undefined;
    switch (url) {
      case '/api/docker/network/container': return [];
      case '/api/docker/container/stopped?size=0': throw new Error('Unavailable');
      case '/api/docker/image': return [{ ID: image.ID, Repository: image.Repository, Tag: image.Tag, ScanName: image.ScanName }];
      case '/api/docker/volume/memberships': return membership.promise;
      default: throw new Error('Unrelated inventory');
    }
  });
  const { store } = renderDocketeer(<Alert />, {
    containers, networks: { networkContainerList: [{ networkId: 'b'.repeat(64), networkName: 'old', containers: [] }] },
    volumes: { inventory: [{ Name: 'persisted', containers: [worker] }] },
    images: { imagesList: [scanned, gone], isSaved: true, loaded: true, timeStamp: 'saved' },
  });
  act(() => { store.actions.requestConfirmation({ kind: 'prune', scope: 'system' }); });
  fireEvent.click(screen.getByRole('button', { name: 'Clean up system' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({ url: '/api/docker/volume/memberships' })));
  expect(screen.getByRole('status').textContent).toMatch(/in progress/);
  await act(async () => membership.resolve([{ Name: 'persisted', containers: [] }]));
  expect(screen.getByRole('status').textContent).toMatch(/Completed.*inventory could not be refreshed/);
  expect(store.getState().volumes.inventory).toEqual([{ Name: 'persisted', containers: [] }]);
  expect(store.getState().images.imagesList).toEqual([scanned]);
  expect(store.getState().images.isSaved).toBe(false);
  expect(store.getState().networks.networkContainerList).toEqual([]);
  expect(request).toHaveBeenCalledTimes(5);
});

test('system prune refreshes Docker metadata for surviving tags and preserves their saved scan batch', async () => {
  const tags = ['v1', 'v2'].map((tag, i) => ({ ...image, Tag: tag, ScanName: 'demo/worker:' + tag,
    Containers: '2', CreatedSince: '1 hour ago', Size: '1 MB', scanId: 'scan-' + tag, Vulnerabilities: { High: i + 1 } }));
  const request = desktopRequest(({ method }) => method === 'DELETE' ? undefined
    : tags.toReversed().map(({ ID, Repository, Tag, ScanName }) =>
      ({ ID, Repository, Tag, ScanName, Containers: '1', CreatedSince: '2 hours ago' })));
  const { store } = renderDocketeer(<Alert />, {
    images: { imagesList: tags, loaded: true, isSaved: true, savedBatch: 'saved', timeStamp: 'saved' },
  });
  act(() => { store.actions.requestConfirmation({ kind: 'prune', scope: 'system' }); });
  fireEvent.click(screen.getByRole('button', { name: 'Clean up system' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Completed/));
  expect(store.getState().images).toMatchObject({ isSaved: true, savedBatch: 'saved' });
  expect(store.getState().images.imagesList).toEqual(tags.toReversed().map(({ Size: _size, ...tag }) =>
    ({ ...tag, Containers: '1', CreatedSince: '2 hours ago' })));
  expect(request).toHaveBeenCalledTimes(2);
});

test('Containers creates the configured image only after submission', async () => {
  const id = 'sha256:' + 'd'.repeat(64);
  const start = Promise.withResolvers();
  const request = desktopRequest(({ method, url }) => method === 'POST' ? start.promise :
    url === '/api/docker/image' ? [{ ID: id, Repository: 'demo/worker', Tag: 'v2' }] : []);
  renderDocketeer(<><Containers /><Alert /></>, { containers });
  fireEvent.click(screen.getByRole('button', { name: 'Create container from image…' }));
  await screen.findByRole('option', { name: 'demo/worker:v2' });
  fireEvent.change(screen.getByLabelText('Local image'), { target: { value: 'demo/worker:v2' } });
  fireEvent.change(screen.getByLabelText('Container name'), { target: { value: 'my-worker' } });
  fireEvent.change(screen.getByLabelText('Localhost TCP port (optional)'), { target: { value: '8080' } });
  fireEvent.change(screen.getByLabelText('Container TCP port'), { target: { value: '80' } });
  expect(request.mock.calls.some(([call]) => call.method === 'POST')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Create and start' }));
  const dialog = screen.getByRole('dialog');
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  fireEvent.submit(dialog.querySelector('form'));
  expect(dialog.open).toBe(true);
  expect(request.mock.calls.filter(([call]) => call.method === 'POST')).toHaveLength(1);
  expect(request.mock.calls.find(([call]) => call.method === 'POST')[0].data).toEqual({
    imageName: id, containerName: 'my-worker', detached: true, ports: { host: 8080, container: 80 },
  });
  await act(async () => start.resolve());
  expect(screen.getByText('Started container my-worker.')).toBeTruthy();
});

test('an existing toast stays dismissible inside a modal without closing the dialog', async () => {
  desktopRequest(async () => []);
  const { store } = renderDocketeer(<><Containers /><Alert /></>, { containers });
  act(() => { store.actions.createAlert('Fixture notice', 30, 'info'); });
  expect(screen.getByRole('status').textContent).toBe('Fixture notice');
  fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
  const dialog = screen.getByRole('dialog');
  await waitFor(() => expect(dialog.contains(screen.getByText('Fixture notice'))).toBe(true));
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
  expect(screen.queryByText('Fixture notice')).toBeNull();
  expect(dialog.open).toBe(true);
});
