import { fireEvent, render, screen } from '@testing-library/react';
import { renderDocketeer } from '../../test/ui-fixture';

import Network from '../../ui/src/components/Network/Network';
import NetworkDiagram from '../../ui/src/components/Network/NetworkDiagram';

const member = (ID, Name) => ({ ID, Name });
const inventory = [
  { networkName: 'same', networkId: 'n1', containers: [member('c1', 'same'), member('c2', 'same')] },
  { networkName: 'same', networkId: 'n2', containers: [member('c1', 'same')] },
  { networkName: 'empty', networkId: 'n3', containers: [] },
];

test('Sankey uses Docker identities across duplicate labels and removes obsolete nodes and links', () => {
  const { container, rerender, unmount } = render(<NetworkDiagram inventory={inventory} />);
  const svg = screen.getByRole('img', { name: 'Network and container connections' });
  expect(svg.querySelectorAll('rect')).toHaveLength(4);
  expect(svg.querySelectorAll('path')).toHaveLength(3);
  expect([...svg.querySelectorAll('g > text')].map(node => node.textContent)).toEqual(Array(4).fill('same'));
  expect([...svg.querySelectorAll('rect title')].map(node => node.textContent).sort()).toEqual([
    'same\n1 connection', 'same\n1 connection', 'same\n2 connections', 'same\n2 connections',
  ]);
  expect(svg.querySelector('path').getAttribute('d')).toMatch(/^M[\d.]+,[\d.]+C/);
  expect(svg.getAttribute('viewBox')).toBe('0 0 1100 150');
  expect(svg.style.maxWidth).toBe('100%');
  const existingTarget = svg.querySelectorAll('rect')[1];
  rerender(<NetworkDiagram inventory={[inventory[1]]} />);
  expect(svg.querySelectorAll('path')).toHaveLength(1);
  expect(svg.querySelectorAll('rect')).toHaveLength(2);
  expect(svg.contains(existingTarget)).toBe(true);
  fireEvent.resize(window);
  expect(container.querySelectorAll('svg')).toHaveLength(1);
  rerender(<NetworkDiagram inventory={[inventory[2]]} />);
  expect(container.querySelector('svg')).toBeNull();
  rerender(<NetworkDiagram inventory={inventory} />);
  expect(container.querySelectorAll('path')).toHaveLength(3);
  unmount();
  expect(container.childNodes).toHaveLength(0);
});

test('a dense network inventory keeps visible links beyond the palette length', () => {
  const rows = Array.from({ length: 40 }, (_, index) => ({
    networkName: 'network' + index, networkId: index.toString(16).padStart(64, '0'), containers: [member('shared', 'shared')],
  }));
  const { container } = render(<NetworkDiagram inventory={rows} />);
  const paths = [...container.querySelectorAll('path')];
  expect(paths).toHaveLength(40);
  for (const path of paths) {
    expect(path.getAttribute('stroke')).toBeTruthy();
    expect(Number(path.getAttribute('stroke-width'))).toBeGreaterThan(0);
    expect(path.getAttribute('d')).not.toContain('NaN');
  }
});

test('overview exposes memberships and empty networks without mutation controls', () => {
  renderDocketeer(<Network />, { networks: { networkContainerList: inventory } });
  expect(screen.getAllByRole('list', { name: 'Connections for same' }).map(list => list.children.length)).toEqual([2, 1]);
  expect(screen.getByText('Empty networks (1)')).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: 'Prune unused networks…' })]);
});
