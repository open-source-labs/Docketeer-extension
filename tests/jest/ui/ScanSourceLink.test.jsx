import { fireEvent, render, screen } from '@testing-library/react';
import { createDockerDesktopClient } from '@docker/extension-api-client';
import { ScanSourceLink } from '../../../ui/src/components/ImageCard/InfoModal/InfoModal';

const href = 'https://example.org/advisories/1';
test('Desktop opens the validated URL once', () => {
  const openExternal = jest.fn();
  createDockerDesktopClient.mockReturnValue({ host: { openExternal } });
  render(<ScanSourceLink source={href} label="Advisory" />);
  expect(fireEvent.click(screen.getByRole('link', { name: 'Advisory' }))).toBe(false);
  expect(openExternal.mock.calls).toEqual([[href]]);
});

test('browser uses an isolated native link when the SDK is unavailable', () => {
  createDockerDesktopClient.mockImplementation(() => { throw new Error('Standalone'); });
  render(<ScanSourceLink source={href} label="Advisory" />);
  const link = screen.getByRole('link');
  // Observe the default action, then cancel navigation in jsdom.
  let intercepted;
  document.addEventListener('click', e => { intercepted = e.defaultPrevented; e.preventDefault(); }, { once: true });
  fireEvent.click(link);
  expect(intercepted).toBe(false);
  expect([link.href, link.target, link.rel]).toEqual([href, '_blank', 'noopener noreferrer']);
});
test.each(['about:blank', 'file:///fixture', 'http://example.org', '/relative', 'https://user@example.org'])
('unsupported source %s is rendered as text', source => {
  render(<ScanSourceLink source={source} label="Advisory" />);
  expect(screen.getByText('Advisory')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
});
