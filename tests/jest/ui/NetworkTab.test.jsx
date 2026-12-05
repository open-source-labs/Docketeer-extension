import { screen } from '@testing-library/react';
import { renderDocketeer } from '../support/ui-fixture';

import Network from '../../../ui/src/components/Network/Network';

const member = (ID, Name) => ({ ID, Name });
const inventory = [
  { networkName: 'same', networkId: 'n1', containers: [member('c1', 'same'), member('c2', 'same')] },
  { networkName: 'same', networkId: 'n2', containers: [member('c1', 'same')] },
  { networkName: 'empty', networkId: 'n3', containers: [] },
];

test('overview exposes memberships and empty networks without mutation controls', () => {
  renderDocketeer(<Network />, { networks: { networkContainerList: inventory } });
  expect(screen.getAllByRole('list', { name: 'Connections for same' }).map(list => list.children.length)).toEqual([2, 1]);
  expect(screen.getByText('Empty networks (1)')).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: 'Prune unused networks…' })]);
});
