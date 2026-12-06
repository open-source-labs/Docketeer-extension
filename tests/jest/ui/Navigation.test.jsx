import { screen, waitFor } from '@testing-library/react';
import App from '../../../ui/src/App';
import { desktopRequest, renderDocketeer } from '../support/ui-fixture';

afterEach(() => window.history.replaceState(null, '', '/'));

test.each([['#/', '#/images', 'Images'], ['#/system-cleanup?old=1', '#/containers', 'Containers']])(
  '%s replaces the current history entry', async (from, to, label) => {
    desktopRequest(async () => []);
    window.history.replaceState(null, '', from);
    const length = window.history.length;
    renderDocketeer(<App />);
    await waitFor(() => expect(window.location.hash).toBe(to));
    expect(window.history.length).toBe(length);
    expect(screen.getByRole('link', { name: label, current: 'page' }).getAttribute('href')).toBe(to);
  });

test('a mixed-case deep link retains its query, fragment and active navigation', async () => {
  desktopRequest(async () => []);
  const hash = '#/CoNtAiNeRs/?view=all#detail';
  window.history.replaceState(null, '', hash);
  renderDocketeer(<App />);
  await screen.findByRole('heading', { name: 'Containers', level: 1 });
  expect(screen.getByRole('link', { name: 'Containers', current: 'page' }).getAttribute('href')).toBe('#/containers');
  expect(window.location.hash).toBe(hash);
});

test('an unknown page stays unmatched', () => {
  window.history.replaceState(null, '', '#/unknown');
  renderDocketeer(<App />);
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(window.location.hash).toBe('#/unknown');
});
