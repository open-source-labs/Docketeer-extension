import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import VolumeHistory from '../../../ui/src/components/VolumeHistory/VolumeHistory';
import Alert from '../../../ui/src/components/Alert/Alert';
import { renderDocketeer, desktopRequest } from '../support/ui-fixture';

test.each([true, false])('search and remove a volume (service succeeds: %s)', async success => {
  let names = ['alpha', 'beta'];
  const request = desktopRequest(async ({ method, url }) => {
    if (method === 'DELETE' && url === '/api/docker/volume/beta') {
      if (!success) throw new Error('in use');
      names = ['alpha'];
      return;
    }
    if (url === '/api/docker/volume') return names.map(Name => ({ Name }));
    if (url.endsWith('/containers')) return [];
    throw new Error('Unexpected volume request');
  });
  const { store } = renderDocketeer(<><VolumeHistory /><Alert /></>);
  await waitFor(() => expect(store.getState().volumes.inventory).toHaveLength(2));
  fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
  expect(screen.getAllByRole('button', { name: 'Remove volume' })).toHaveLength(2);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'BETA' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find' }));
  expect(screen.queryByText('alpha')).toBeNull();
  expect(screen.getByText('beta')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Remove volume' }));
  expect(screen.getByRole('dialog', { name: /Permanently remove volume beta and its stored data/ })).toBeTruthy();
  expect(request.mock.calls.some(([call]) => call.method === 'DELETE')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Remove volume' }));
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
  const request = desktopRequest(async ({ method, url }) => {
    if (method === 'DELETE') return;
    if (url === '/api/docker/volume') return [{ Name: 'old' }];
    return members.promise;
  });
  const { store } = renderDocketeer(<><VolumeHistory /><Alert /></>, {
    volumes: { inventory: [{ Name: 'old', containers: [] }] },
  });
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole('button', { name: 'Remove volume' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove volume' }));
  await waitFor(() => expect(store.getState().volumes.inventory).toEqual([]));
  await act(async () => members.resolve([]));
  expect(store.getState().volumes.inventory).toEqual([]);
});

test('a stopped container still holds its volume', async () => {
  const request = desktopRequest(async ({ url }) => url.endsWith('/containers')
    ? [{ ID: 'abc', Names: 'db', State: 'exited' }] : [{ Name: 'records' }]);
  renderDocketeer(<VolumeHistory />);
  const action = await screen.findByRole('button', { name: 'In use' });
  expect(action.disabled).toBe(true);
  fireEvent.click(action);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(request.mock.calls.some(([call]) => call.method === 'DELETE')).toBe(false);
});
