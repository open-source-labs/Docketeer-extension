import { act, screen } from '@testing-library/react';
import { desktopRequest, renderDocketeer } from '../support/ui-fixture';

import Network from '../../../ui/src/components/Network/Network';

const member = (ID, Name) => ({ ID, Name });
const inventory = [
  { networkName: 'same', networkId: 'n1', containers: [member('c1', 'same'), member('c2', 'same')] },
  { networkName: 'same', networkId: 'n2', containers: [member('c1', 'same')] },
  { networkName: 'empty', networkId: 'n3', containers: [] },
];

test('a failed network refresh distinguishes stale rows from a confirmed empty inventory', async () => {
  desktopRequest().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
  const {store} = renderDocketeer(<Network />, { networks: {networkContainerList: inventory} });
  await act(async () => { await expect(store.actions.fetchNetworkAndContainer()).rejects.toThrow('offline'); });
  expect(screen.getByRole('alert').textContent).toMatch(/out of date/);
  expect(screen.getByText('Empty networks (1)')).toBeTruthy();
  await act(async () => { await store.actions.fetchNetworkAndContainer(); });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('No networks to display.')).toBeTruthy();
});

test('overview exposes memberships and empty networks without mutation controls', () => {
  renderDocketeer(<Network />, { networks: { networkContainerList: inventory } });
  expect(screen.getAllByRole('list', { name: 'Connections for same' }).map(list => list.children.length)).toEqual([2, 1]);
  expect(screen.getByText('Empty networks (1)')).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: 'Prune unused networks…' })]);
});
