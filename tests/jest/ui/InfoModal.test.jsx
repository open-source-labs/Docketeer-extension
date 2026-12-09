import { fireEvent, render, screen } from '@testing-library/react';
import InfoModal from '../../../ui/src/components/ImageCard/InfoModal/InfoModal';

test('expands findings in order and searches the entire scan across severity levels', () => {
  const high = Array.from({ length: 101 }, (_, i) => ({ Package: 'package-' + i, Severity: 'High' }));
  const low = [{ Package: 'other-package', Severity: 'Low', 'Vulnerability ID': 'ADV-42' }];
  render(<InfoModal image={{ Everything: { high, low }, Vulnerabilities: { High: 101, Low: 1 } }} severity="high" />);
  expect(screen.queryByText('package-100')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Show more findings/ }));
  expect(document.activeElement).toBe(screen.getByText('package-100').closest('tr'));
  expect(screen.queryByRole('button', { name: /Show more findings/ })).toBeNull();

  const search = screen.getByRole('searchbox');
  search.focus();
  fireEvent.change(search, { target: { value: 'adv-42' } });
  expect(screen.getByText('other-package')).toBeTruthy();
  fireEvent.change(search, { target: { value: '' } });
  expect(document.activeElement).toBe(search);
  expect(screen.queryByText('package-100')).toBeNull();
  expect(screen.getByRole('button', { name: /100 of 101 shown/ })).toBeTruthy();
});
