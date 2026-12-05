import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import Containers from '../../../ui/src/components/Containers/Containers';
import { ContainerService } from '../../../ui/src/models/docker/ContainerService';
import Alert from '../../../ui/src/components/Alert/Alert';
import { renderDocketeer, desktopRequest } from '../support/ui-fixture';

const running = { ID: 'a', Names: 'api', Image: 'api:v1' };
const stopped = { ID: 'b', Names: 'worker', Image: 'worker:v1' };
beforeEach(() => jest.spyOn(ContainerService, 'sample').mockResolvedValue(null));
afterEach(() => jest.restoreAllMocks());

test.each([
  ['Stop', 'api', 'POST', '/api/docker/container/stop', { id: 'a' }],
  ['Run', 'worker', 'POST', '/api/docker/container/start', { id: 'b' }],
  ['Remove', 'worker', 'DELETE', '/api/docker/container/b', {}],
])('%s waits for confirmation and acts only on the selected container', async (button, name, method, url, data) => {
  const request = desktopRequest(async () => []);
  renderDocketeer(<><Containers /><Alert /></>, {
    containers: { runningList: [running], stoppedList: [stopped] },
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
    '/api/docker/container/running', '/api/docker/container/stopped',
  ]);
});

test('empty inventory presents the existing loading state', () => {
  desktopRequest();
  renderDocketeer(<Containers />);
  expect(screen.getByText('Loading containers, please wait...')).toBeTruthy();
});

test('Networks attaches the selected container and refreshes membership', async () => {
  const request = desktopRequest(async ({ url }) => url === '/api/docker/container/running'
    ? [{ ...running, Networks: ['demo'] }] : []);
  renderDocketeer(<Containers />, {
    containers: { runningList: [{ ...running, Networks: [] }], stoppedList: [] },
    networks: { networkContainerList: [{ networkId: 'a'.repeat(64), networkName: 'demo', containers: [] }] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Manage networks' }));
  expect(screen.getByRole('dialog', { name: 'Manage networks' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  await waitFor(() => expect(request.mock.calls).toEqual([
    [expect.objectContaining({ url: '/api/docker/network/container', method: 'POST', data: { networkName: 'a'.repeat(64), containerName: running.ID } })],
    [expect.objectContaining({ url: '/api/docker/network/container', method: 'GET' })],
    [expect.objectContaining({ url: '/api/docker/container/running', method: 'GET' })],
  ]));
  expect(await screen.findByText('demo', { selector: 'p' })).toBeTruthy();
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

test('only running cards in view request measurements and the SDK rejects a different identity', async () => {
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
    renderDocketeer(<Containers />, { containers: { runningList: [{ ...running, ID: short }], stoppedList: [stopped] } });
    expect(request).not.toHaveBeenCalled();
    act(() => { for (const o of observers) o.send(o.targets.map(target => ({ target, isIntersecting: true }))); });
    await screen.findByText('7.83%');
    expect(screen.getByText('2KiB / 8KiB')).toBeTruthy();
    expect(screen.getByText('0B / 1B')).toBeTruthy();
    expect(request.mock.calls.map(([r]) => r.data.id)).toEqual([short]);
    await expect(ContainerService.sample('f'.repeat(12), new AbortController().signal)).rejects.toThrow('Invalid container statistics');
  } finally { delete globalThis.IntersectionObserver; }
});

test.each(['Escape', 'backdrop'])('network dialog restores focus and scrolling after %s', async dismissal => {
  desktopRequest();
  renderDocketeer(<Containers />, {
    containers: { runningList: [{ ...running, Networks: [] }], stoppedList: [] },
    networks: { networkContainerList: [] },
  });
  const opener = screen.getByRole('button', { name: 'Manage networks' });
  opener.focus();
  fireEvent.click(opener);
  const dialog = screen.getByRole('dialog', { name: 'Manage networks' });
  expect(document.body.style.overflow).toBe('hidden');
  if (dismissal === 'Escape') {
    fireEvent.keyDown(dialog, { key: 'Escape' });
  } else {
    const outside = dialog.parentElement;
    fireEvent.mouseDown(outside);
    fireEvent.click(outside);
  }
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(document.activeElement).toBe(opener);
  expect(document.body.style.overflow).toBe('');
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

test('equal network names and a reused container name use the selected Docker identities', async () => {
  const container = { ...running, ID: '0123456789ab' };
  const networks = [
    { networkId: 'one', networkName: 'shared', containers: [{ ID: 'f'.repeat(64), Name: container.Names }] },
    { networkId: 'two', networkName: 'shared', containers: [{ ID: container.ID.padEnd(64, '0'), Name: 'previous-name' }] },
  ];
  const request = desktopRequest(async ({ method }) => method === 'GET' ? networks : undefined);
  renderDocketeer(<Containers />, {
    containers: { runningList: [container], stoppedList: [] },
    networks: { networkContainerList: networks },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Manage networks' }));
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({
    method: 'DELETE', url: '/api/docker/network/removeContainer?networkName=two&containerName=' + container.ID,
  })));
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({
    method: 'POST', data: { networkName: 'one', containerName: container.ID },
  })));
});
