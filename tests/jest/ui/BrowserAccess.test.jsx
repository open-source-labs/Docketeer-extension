/**
 * @jest-environment-options {"url":"http://localhost:4000"}
 */
import { randomBytes } from 'node:crypto';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import BrowserAccess from '../../../ui/src/components/BrowserAccess';
import { browserRequest } from '../../../ui/src/models/browserSession';

test('the credential gate verifies before mount, relocks on rotation and never replays an action', async () => {
  render(<BrowserAccess><h1>Container inventory</h1></BrowserAccess>);
  await expect(browserRequest('/api/docker/container/running', {})).rejects.toThrow('Enter the browser token');
  expect(fetch).not.toHaveBeenCalled();
  const submit = (value, status) => {
    fetch.mockResolvedValueOnce({ status });
    fireEvent.change(screen.getByLabelText('Browser token'), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  };
  const token = () => randomBytes(32).toString('hex');
  submit(token(), 401);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.getByLabelText('Browser token').value).toBe('');
  expect(screen.queryByRole('heading', { name: 'Container inventory' })).toBeNull();
  submit(token(), 204);
  expect(await screen.findByRole('heading', { name: 'Container inventory' })).toBeTruthy();
  expect(window.localStorage.length + window.sessionStorage.length).toBe(0);

  fetch.mockResolvedValueOnce({ status: 401 });
  await act(async () => { await browserRequest('/api/docker/system/prune', { method: 'DELETE' }); });
  expect(screen.queryByRole('heading', { name: 'Container inventory' })).toBeNull();
  submit(token(), 204);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Container inventory' })).toBeTruthy());
  expect(fetch.mock.calls.map(([url, opts]) => [new URL(url).pathname, opts.method])).toEqual([
    ['/api/session', 'POST'], ['/api/session', 'POST'], ['/api/docker/system/prune', 'DELETE'], ['/api/session', 'POST'],
  ]);
});
