import { act, fireEvent, screen, within, waitFor } from '@testing-library/react';
import VolumeHistory from '../../../ui/src/components/VolumeHistory/VolumeHistory';
import Alert from '../../../ui/src/components/Alert/Alert';
import { fetchAllContainersOnVolumes } from '../../../ui/src/reducers/volumeReducer';
import { renderDocketeer, desktopRequest } from '../support/ui-fixture';

const membershipsPath = '/api/docker/volume/memberships';

test.each([true, false])('search and remove a volume (service succeeds: %s)', async success => {
  let names = ['alpha', 'beta'];
  const request = desktopRequest(async ({ method, url }) => {
    if (method === 'DELETE' && url === '/api/docker/volume/beta') {
      if (!success) throw new Error('in use');
      names = ['alpha'];
      return;
    }
    if (url === membershipsPath) return names.map(Name => ({ Name, containers: [] }));
    if (url === '/api/docker/volume/beta/containers?size=0') return [];
    throw new Error('Unexpected volume request');
  });
  const { store } = renderDocketeer(<><VolumeHistory /><Alert /></>);
  await waitFor(() => expect(store.getState().volumes.inventory).toHaveLength(2));
  expect(request.mock.calls).toEqual([[expect.objectContaining({ method: 'GET', url: membershipsPath })]]);
  fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
  expect(screen.getAllByRole('button', { name: 'Remove volume' })).toHaveLength(2);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'BETA' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find' }));
  expect(screen.queryByText('alpha')).toBeNull();
  expect(screen.getByText('beta')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Remove volume' }));
  expect(screen.getByRole('dialog', { name: /Permanently remove volume beta and its stored data/ })).toBeTruthy();
  expect(request.mock.calls.some(([call]) => call.method === 'DELETE')).toBe(false);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove volume' }));
  if (success) {
    await waitFor(() => expect(store.getState().volumes.inventory.map(row => row.Name)).toEqual(['alpha']));
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(screen.getByText('alpha')).toBeTruthy();
    expect(screen.queryByText('beta')).toBeNull();
  } else {
    expect(await screen.findByText(/Could not remove volume beta/)).toBeTruthy();
    expect(screen.getByText('beta')).toBeTruthy();
  }
  const deletes = request.mock.calls.filter(([call]) => call.method === 'DELETE');
  expect(deletes).toEqual([[expect.objectContaining({ url: '/api/docker/volume/beta' })]]);
});

test('a late membership read cannot restore a volume after acknowledged removal', async () => {
  const members = Promise.withResolvers();
  const removal = Promise.withResolvers();
  const oldRows = [{ Name: 'old', containers: [] }];
  const request = desktopRequest().mockResolvedValueOnce(oldRows)
    .mockImplementationOnce(() => removal.promise)
    .mockImplementationOnce(() => members.promise);
  const { store } = renderDocketeer(<><VolumeHistory /><Alert /></>);
  fireEvent.click(await screen.findByRole('button', { name: 'Remove volume' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove volume' }));
  let refresh;
  act(() => { refresh = store.dispatch(fetchAllContainersOnVolumes()); });
  expect(request).toHaveBeenCalledTimes(3);
  await act(async () => removal.resolve());
  await waitFor(() => expect(store.getState().volumes.inventory).toEqual([]));
  await act(async () => { members.resolve(oldRows); await refresh; });
  expect(store.getState().volumes.inventory).toEqual([]);
});

test.each(['exited', 'created'])('a container in state %s still holds its volume', async State => {
  const request = desktopRequest(async () => [
    { Name: 'records', containers: [{ ID: 'a'.repeat(64), Names: 'db', State, Status: State }] },
  ]);
  renderDocketeer(<VolumeHistory />);
  const action = await screen.findByRole('button', { name: 'In use' });
  expect(action.disabled).toBe(true);
  fireEvent.click(action);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(request.mock.calls.some(([call]) => call.method === 'DELETE')).toBe(false);
});

test('unchecked or malformed membership disables removal even with a previously empty volume', async () => {
  const response = Promise.withResolvers();
  const request = desktopRequest(() => response.promise);
  renderDocketeer(<VolumeHistory />, {
    volumes: { inventory: [{ Name: 'records', containers: [] }], inventoryStatus: 'ready' },
  });
  const remove = screen.getByRole('button', { name: 'Remove volume' });
  expect(screen.getByText('Checking volume usage…')).toBeTruthy();
  expect(remove.disabled).toBe(true);
  await act(async () => response.resolve([{ Name: 'records' }]));
  expect(screen.getByText('Volume usage unavailable.')).toBeTruthy();
  expect(screen.queryByText('No container found in this volume')).toBeNull();
  expect(remove.disabled).toBe(true);
  fireEvent.click(remove);
  expect(request.mock.calls).toEqual([[expect.objectContaining({ method: 'GET', url: membershipsPath })]]);
});

test('a pending usage check blocks a volume removal after its prompt opened', async () => {
  const response = Promise.withResolvers();
  const request = desktopRequest().mockResolvedValueOnce([{ Name: 'records', containers: [] }])
    .mockImplementationOnce(() => response.promise);
  const { store } = renderDocketeer(<><VolumeHistory /><Alert /></>);
  fireEvent.click(await screen.findByRole('button', { name: 'Remove volume' }));
  let refresh;
  act(() => { refresh = store.dispatch(fetchAllContainersOnVolumes()); });
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove volume' }));
  expect(await screen.findByText(/Volume usage changed or is unavailable/)).toBeTruthy();
  expect(request.mock.calls.map(([call]) => call.method)).toEqual(['GET', 'GET']);
  await act(async () => { response.resolve([]); await refresh; });
});
