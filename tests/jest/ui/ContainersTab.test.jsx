import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react';
import { useContainerStats } from '../../../ui/src/components/Containers/useContainerStats';
import Containers from '../../../ui/src/components/Containers/Containers';
import { ContainerService } from '../../../ui/src/models/docker/ContainerService';
import { NetworkService } from '../../../ui/src/models/docker/NetworkService';
import Alert from '../../../ui/src/components/Alert/Alert';
import App from '../../../ui/src/App';
import { renderDocketeer, desktopRequest } from '../support/ui-fixture';

const running = { ID: 'a', Names: 'api', Image: 'api:v1' };
const stopped = { ID: 'b', Names: 'worker', Image: 'worker:v1' };
beforeEach(() => jest.spyOn(ContainerService, 'sample').mockResolvedValue(null));
afterEach(() => jest.restoreAllMocks());

test.each([
  ['Stop', 'api', 'POST', '/api/docker/container/stop', { id: 'a'.repeat(64) }],
  ['Run', 'worker', 'POST', '/api/docker/container/start', { id: 'b' }],
  ['Remove', 'worker', 'DELETE', '/api/docker/container/b', {}],
])('%s waits for confirmation and acts only on the selected container', async (button, name, method, url, data) => {
  const request = desktopRequest(async () => []);
  renderDocketeer(<><Containers /><Alert /></>, {
    containers: { runningList: [{ ...running, statsId: 'a'.repeat(64) }], stoppedList: [stopped] },
  });
  expect(screen.getAllByText('Count: 1')).toHaveLength(2);
  expect(screen.getByRole('heading', { name: 'api' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'worker' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: button }));
  expect(screen.getByText(new RegExp('Are you sure.*' + name))).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: button }));
  fireEvent.click(screen.getByRole('button', { name: { Stop: 'Stop container', Run: 'Start container', Remove: 'Remove container' }[button] }));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
  expect(request.mock.calls[0]).toEqual([{ method, url, data, headers: {} }]);
  expect(request.mock.calls.slice(1).map(([r]) => r.url).sort()).toEqual([
    '/api/docker/container/running?size=0', '/api/docker/container/stopped?size=0',
  ]);
});

test('empty inventory presents the existing loading state', () => {
  desktopRequest();
  renderDocketeer(<Containers />);
  expect(screen.getByText('Loading containers, please wait...')).toBeTruthy();
});

test('the Engine status and container creation age describe different events', () => {
  renderDocketeer(<Containers />, { containers: {
    runningList: [{ ...running, RunningFor: '3 days ago', Status: 'Up 5 minutes' }],
    stoppedList: [{ ...stopped, RunningFor: '9 days ago', Status: 'Exited (0) 1 hour ago' }],
  } });
  expect(screen.getAllByText('Created:').map(el => el.parentElement.textContent)).toEqual([
    'Created: 3 days ago', 'Created: 9 days ago',
  ]);
  expect(screen.getAllByText('Status:').map(el => el.parentElement.textContent)).toEqual([
    'Status: Up 5 minutes', 'Status: Exited (0) 1 hour ago',
  ]);
});

test('Networks attaches the selected container and refreshes membership', async () => {
  const network = { networkId: 'a'.repeat(64), networkName: 'demo', containers: [] };
  let connected = false;
  const request = desktopRequest(async ({ method, url }) => {
    if (method === 'POST') { connected = true; return; }
    if (url === '/api/docker/container/running?size=0') return [{ ...running, Networks: ['demo'] }];
    return [{ ...network, containers: connected ? [{ ID: running.ID, Name: running.Names }] : [] }];
  });
  renderDocketeer(<Containers />, {
    containers: { runningList: [{ ...running, Networks: [] }], stoppedList: [] },
  });
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Manage networks' }));
  expect(screen.getByRole('dialog', { name: 'Manage networks' })).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: 'Connect' }));
  await waitFor(() => expect(request.mock.calls).toEqual([
    [expect.objectContaining({ url: '/api/docker/network/container', method: 'GET' })],
    [expect.objectContaining({ url: '/api/docker/network/container', method: 'POST', data: { networkName: 'a'.repeat(64), containerName: running.ID } })],
    [expect.objectContaining({ url: '/api/docker/network/container', method: 'GET' })],
    [expect.objectContaining({ url: '/api/docker/container/running?size=0', method: 'GET' })],
  ]));
  expect(await screen.findByRole('button', { name: 'Disconnect' })).toBeTruthy();
});

test('the Containers route skips network inventory and the Networks route loads it', async () => {
  const request = desktopRequest(async ({ url }) => {
    if (url === '/api/docker/container/running?size=0') return [running];
    if (url === '/api/docker/network/container') {
      return [{ networkId: 'a'.repeat(64), networkName: 'demo', containers: [] }];
    }
    return [];
  });
  window.history.replaceState(null, '', '#/containers');
  renderDocketeer(<App />);
  await screen.findByRole('button', { name: 'Manage networks' });
  expect(request.mock.calls.map(([call]) => call.url)).toEqual([
    '/api/docker/container/running?size=0', '/api/docker/container/stopped?size=0',
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'More pages and actions' }));
  fireEvent.click(screen.getByRole('link', { name: 'Networks' }));
  expect(await screen.findByText('demo', { selector: 'th' })).toBeTruthy();
  expect(request.mock.calls.map(([call]) => call.url)).toEqual([
    '/api/docker/container/running?size=0', '/api/docker/container/stopped?size=0', '/api/docker/network/container',
  ]);
});

test('the network dialog discards a closed session response, handles failure and retries', async () => {
  const stale = Promise.withResolvers();
  const current = Promise.withResolvers();
  const network = networkName => [{ networkId: 'a'.repeat(64), networkName, containers: [] }];
  const request = desktopRequest().mockImplementationOnce(() => stale.promise)
    .mockImplementationOnce(() => current.promise).mockResolvedValueOnce(network('fresh'));
  const read = jest.spyOn(NetworkService, 'getAllContainersOnAllNetworks');
  renderDocketeer(<Containers />, {
    containers: { runningList: [running], stoppedList: [] },
    networks: { networkContainerList: network('cached') },
  });
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Manage networks' }));
  open();
  expect(screen.getByText('Loading network memberships…')).toBeTruthy();
  expect(screen.queryByText('cached')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(read.mock.calls[0][0].aborted).toBe(true);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  open();
  await act(async () => stale.resolve(network('stale')));
  expect(screen.queryByText('stale')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
  await act(async () => current.reject(new Error('Docker unavailable')));
  expect(screen.getByRole('alert').textContent).toBe('Could not load network memberships.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('fresh')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Connect' }).disabled).toBe(false);
  expect(request).toHaveBeenCalledTimes(3);
});

test('a viewport change retains only overlapping readings until their next sample settles', async () => {
  const refresh = Promise.withResolvers();
  const sample = { cpuPercent: 3, workingSet: null, limit: null, rx: null, tx: null, readBytes: null, writeBytes: null };
  ContainerService.sample.mockResolvedValueOnce(sample).mockResolvedValueOnce(sample)
    .mockImplementation(id => id === 'b' ? refresh.promise : Promise.resolve({ ...sample, cpuPercent: 4 }));
  const { result, rerender } = renderHook(({ ids }) => useContainerStats(ids), { initialProps: { ids: 'a,b' } });
  await waitFor(() => expect(result.current.size).toBe(2));
  rerender({ ids: 'b,c' });
  expect([...result.current.keys()]).toEqual(['b']);
  expect(result.current.get('b').CPUPerc).toBe('3.00%');
  await act(async () => refresh.reject(new Error('sample failed')));
  expect([...result.current.keys()]).toEqual(['c']);
  expect(result.current.get('c').CPUPerc).toBe('4.00%');
});

test('a newly visible card joins the first batch and every retained card still refreshes', async () => {
  const sample = { cpuPercent: 3 };
  ContainerService.sample.mockResolvedValue(sample);
  const { result, rerender } = renderHook(({ ids }) => useContainerStats(ids), { initialProps: { ids: 'a,b,c' } });
  await waitFor(() => expect(result.current.size).toBe(3));
  const firstBatch = Promise.withResolvers();
  ContainerService.sample.mockClear().mockReturnValueOnce(firstBatch.promise).mockResolvedValue({ cpuPercent: 4 });
  rerender({ ids: 'a,b,c,d' });
  expect(ContainerService.sample.mock.calls.map(([id]) => id)).toEqual(['d', 'a', 'b']);
  await act(async () => firstBatch.resolve({ cpuPercent: 4 }));
  expect(ContainerService.sample.mock.calls.map(([id]) => id)).toEqual(['d', 'a', 'b', 'c']);
  expect([...result.current.values()].map(value => value.CPUPerc)).toEqual(Array(4).fill('4.00%'));
});

test('scrolling preserves a pending visible read and ignores an old response after re-entry', async () => {
  const requests = [];
  ContainerService.sample.mockImplementation((id, signal) => {
    const pending = Promise.withResolvers();
    requests.push({ id, signal, ...pending });
    return pending.promise;
  });
  const { result, rerender } = renderHook(({ ids }) => useContainerStats(ids), { initialProps: { ids: 'a,b,c,d' } });
  rerender({ ids: 'b,c,d,e' });
  expect(requests.map(r => [r.id, r.signal.aborted])).toEqual([
    ['a', true], ['b', false], ['c', false], ['d', false],
  ]);
  await act(async () => requests[1].resolve({ cpuPercent: 2 }));
  expect(result.current.get('b').CPUPerc).toBe('2.00%');
  expect(requests.map(r => r.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  rerender({ ids: 'a,b' });
  await act(async () => requests.at(-1).resolve({ cpuPercent: 4 }));
  await act(async () => requests[0].resolve({ cpuPercent: 1 }));
  expect(result.current.get('a').CPUPerc).toBe('4.00%');
});

test('one-shot polling gets the first CPU delta promptly and then spaces steady reads', async () => {
  jest.useFakeTimers();
  const id = 'a'.repeat(64);
  const sample = ContainerService.sample.mockResolvedValueOnce({ cpuPercent: null }).mockResolvedValue({ cpuPercent: 4 });
  const { unmount } = renderHook(() => useContainerStats(id));
  try {
    await act(async () => {});
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(sample).toHaveBeenCalledTimes(2);
    await act(async () => jest.advanceTimersByTimeAsync(2999));
    expect(sample).toHaveBeenCalledTimes(2);
    await act(async () => jest.advanceTimersByTimeAsync(1));
    expect(sample).toHaveBeenCalledTimes(3);
  } finally {
    unmount();
    jest.useRealTimers();
  }
});

test('backgrounding clears a retained reading and ignores a late sample until foregrounded', async () => {
  const pending = Promise.withResolvers();
  const sample = { cpuPercent: 3, workingSet: null, limit: null, rx: null, tx: null, readBytes: null, writeBytes: null };
  ContainerService.sample.mockResolvedValueOnce(sample).mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(sample).mockResolvedValue({ ...sample, cpuPercent: 4 });
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const { result, rerender } = renderHook(({ ids }) => useContainerStats(ids), { initialProps: { ids: 'a' } });
  await waitFor(() => expect(result.current.has('a')).toBe(true));
  rerender({ ids: 'a,b' });
  expect(result.current.has('a')).toBe(true);
  hidden.mockReturnValue(true);
  fireEvent(document, new Event('visibilitychange'));
  expect(result.current.size).toBe(0);
  await act(async () => pending.resolve(sample));
  expect(result.current.size).toBe(0);
  hidden.mockReturnValue(false);
  fireEvent(document, new Event('visibilitychange'));
  await waitFor(() => expect(result.current.get('a')?.CPUPerc).toBe('4.00%'));
});

test('hidden and unmounted Desktop views cancel exactly their pending guest reads', async () => {
  const pending = [];
  const request = desktopRequest(({ url }) => {
    if (url.endsWith('/cancel')) return Promise.resolve();
    const task = Promise.withResolvers();
    pending.push(task);
    return task.promise;
  });
  ContainerService.sample.mockRestore();
  const { unmount } = renderDocketeer(<Containers />, {
    containers: { runningList: [running], stoppedList: [] },
  });
  await waitFor(() => expect(pending).toHaveLength(1));
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  try {
    fireEvent(document, new Event('visibilitychange'));
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(pending).toHaveLength(2));
  } finally { unmount(); hidden.mockRestore(); }
  const calls = request.mock.calls.map(([r]) => r);
  expect(calls.map(r => r.url)).toEqual(['stats', 'stats/cancel', 'stats', 'stats/cancel'].map(p => '/api/docker/container/' + p));
  expect(calls[1].data.token).toBe(calls[0].data.token);
  expect(calls[3].data.token).toBe(calls[2].data.token);
  expect(calls[2].data.token).not.toBe(calls[0].data.token);
  await act(async () => { for (const task of pending) task.resolve(null); });
});

test.each([false, true])('visible cards use their statistics identity when available (%s)', async fullId => {
  const short = '0123456789ab', id = short.padEnd(64, '0');
  const record = { id, cpuPercent: 7.83, started: '2026-11-01T05:00:00Z', time: '2026-11-01T06:00:00Z',
    memory: '4096', workingSet: '2048', limit: '8192', rx: '0', tx: '1', pids: '2', readBytes: null, writeBytes: null };
  const request = desktopRequest(async () => record);
  ContainerService.sample.mockRestore();
  const observers = [];
  globalThis.IntersectionObserver = class {
    constructor(callback) { this.send = callback; this.targets = []; observers.push(this); }
    observe(node) { this.targets.push(node); }
    disconnect() {}
  };
  try {
    renderDocketeer(<Containers />, { containers: { runningList: [{ ...running, ID: short, ...(fullId && { statsId: id }) }], stoppedList: [stopped] } });
    expect(request).not.toHaveBeenCalled();
    act(() => { for (const o of observers) o.send(o.targets.map(target => ({ target, isIntersecting: true }))); });
    await screen.findByText('7.83%');
    expect(screen.getByText('2KiB / 8KiB')).toBeTruthy();
    expect(screen.getByText('0B / 1B')).toBeTruthy();
    expect(request.mock.calls.map(([r]) => r.data.id)).toEqual([fullId ? id : short]);
    await expect(ContainerService.sample('f'.repeat(12), new AbortController().signal)).rejects.toThrow('Invalid container statistics');
  } finally { delete globalThis.IntersectionObserver; }
});

test.each(['Escape', 'backdrop'])('network dialog restores focus after %s', async dismissal => {
  desktopRequest();
  renderDocketeer(<Containers />, {
    containers: { runningList: [{ ...running, Networks: [] }], stoppedList: [] },
    networks: { networkContainerList: [] },
  });
  const opener = screen.getByRole('button', { name: 'Manage networks' });
  opener.focus();
  fireEvent.click(opener);
  const dialog = screen.getByRole('dialog', { name: 'Manage networks' });
  expect(dialog.open).toBe(true);
  if (dismissal === 'Escape') {
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
  } else {
    // Exercise the light-dismiss fallback in a browser without closedBy.
    const pointer = type => new MouseEvent(type, { bubbles: true, clientX: -1 });
    fireEvent(dialog, pointer('pointerdown'));
    fireEvent(dialog, pointer('pointerup'));
  }
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(document.activeElement).toBe(opener);
});

test('a pending stop consumes its prompt and a failed stop does not refresh inventory', async () => {
  const operation = Promise.withResolvers();
  const request = desktopRequest(() => operation.promise);
  renderDocketeer(<><Containers /><Alert /></>, {
    containers: { runningList: [running], stoppedList: [] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  fireEvent.click(screen.getByRole('button', { name: 'Stop container' }));
  expect(screen.queryByRole('button', { name: 'Stop container' })).toBeNull();
  await act(async () => operation.reject(new Error('Docker unavailable')));
  expect(screen.getByText(/Could not stop api/)).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
});

test('applying an unchanged metric filter preserves the hidden metric', async () => {
  desktopRequest();
  renderDocketeer(<Containers />, {
    containers: { runningList: [running], stoppedList: [] },
  });
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
  const apply = () => fireEvent.click(screen.getByRole('button', { name: 'Apply selected' }));
  open();
  fireEvent.click(screen.getByLabelText('CPU %'));
  apply();
  const before = document.body.textContent;
  open();
  expect(screen.getByLabelText('CPU %').checked).toBe(false);
  apply();
  expect(document.body.textContent).toBe(before);
});

test.each([true, false])('network changes use the selected Docker identities (full ID available: %s)', async full => {
  const ID = '0123456789ab';
  const container = { ...running, ID, ...(full && { statsId: ID.padEnd(64, '0') }) };
  const selector = container.statsId ?? ID;
  const networks = [
    { networkId: '1'.repeat(64), networkName: 'shared', containers: [{ ID: full ? ID.padEnd(64, 'f') : 'f'.repeat(64), Name: container.Names }] },
    { networkId: '2'.repeat(64), networkName: 'shared', containers: [{ ID: container.ID.padEnd(64, '0'), Name: 'previous-name' }] },
  ];
  const request = desktopRequest(async ({ method, url }) => method === 'GET' ?
    (url === '/api/docker/network/container' ? networks : [container]) : undefined);
  renderDocketeer(<Containers />, {
    containers: { runningList: [container], stoppedList: [] },
    networks: { networkContainerList: networks },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Manage networks' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({
    method: 'DELETE', url: '/api/docker/network/removeContainer?networkName=' + networks[1].networkId + '&containerName=' + selector,
  })));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Connect' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({
    method: 'POST', data: { networkName: networks[0].networkId, containerName: selector },
  })));
});

test('a pointer gesture that starts inside the network dialog does not dismiss it', async () => {
  desktopRequest(async () => []);
  renderDocketeer(<Containers />, {
    containers: { runningList: [running], stoppedList: [] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Manage networks' }));
  const dialog = screen.getByRole('dialog');
  await screen.findByText('No networks available.');
  fireEvent.pointerDown(screen.getByRole('heading', { name: 'Manage networks' }));
  fireEvent(dialog, new MouseEvent('pointerup', { bubbles: true, clientX: -1 }));
  expect(dialog.open).toBe(true);
});
