import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import ProcessLogs from '../../../ui/src/components/ProcessLogs/ProcessLogs';
import Alert from '../../../ui/src/components/Alert/Alert';
import { renderDocketeer, desktopRequest } from '../support/ui-fixture';

async function downloadCsv() {
  const create = jest.fn(() => 'blob:http://localhost/logs'), revoke = jest.fn();
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  Object.defineProperties(URL, { createObjectURL: { configurable: true, value: create },
    revokeObjectURL: { configurable: true, value: revoke } });
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
    expect(click.mock.instances[0].download).toBe('docketeer-logs.csv');
    const reader = new FileReader();
    const contents = new Promise(resolve => { reader.onload = () => resolve(reader.result); });
    reader.readAsText(create.mock.calls[0][0]);
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:http://localhost/logs'));
    return await contents;
  } finally {
    click.mockRestore();
    delete URL.createObjectURL;
    delete URL.revokeObjectURL;
  }
}

test('exports selected current rows with quoted log text and neutralizes spreadsheet formulas', async () => {
  const first = Promise.withResolvers();
  const rows = message => ({ stderr: [], stdout: [{ containerName: 'api', logMsg: message, timeStamp: 'fixture' }] });
  const request = desktopRequest().mockReturnValueOnce(first.promise).mockResolvedValueOnce(rows('second')).mockResolvedValueOnce({ stdout: [
    { containerName: 'old', logMsg: 'removed', timeStamp: 'fixture' },
    { containerName: 'api', logMsg: '=quoted "value", next', timeStamp: 'fixture' },
    { containerName: 'api', logMsg: 'omit', timeStamp: 'fixture' },
  ], stderr: [] });
  const { store } = renderDocketeer(<><ProcessLogs /><Alert /></>, {
    containers: { runningList: [{ ID: 'a', Names: 'api' }, { ID: 'c', Names: 'constructor' }],
      stoppedList: [{ ID: 'b', Names: 'old' }] },
  });
  fireEvent.change(screen.getByLabelText('Timeframe start'), { target: { value: '2026-11-25T09:42' } });
  fireEvent.click(screen.getByLabelText('api'));
  fireEvent.click(screen.getByText('Get logs'));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  const filters = new URL(request.mock.calls[0][0].url, 'http://localhost').searchParams;
  expect(filters.get('start')).toBe(new Date('2026-11-25T09:42').toISOString());
  expect(filters.has('stop')).toBe(false);
  expect(filters.get('containerNames')).toBe('api');
  fireEvent.click(screen.getByText('Refresh logs'));
  await screen.findByText('second');
  await act(async () => first.resolve(rows('stale')));
  expect(screen.queryByText('stale')).toBeNull();
  fireEvent.click(screen.getByText('Get logs'));
  await screen.findByText('=quoted "value", next');
  expect(screen.queryByText('second')).toBeNull();
  fireEvent.click(screen.getByLabelText('Export log entry 3'));
  act(() => { store.actions.removeContainer('b'); });
  expect(screen.queryByText('removed')).toBeNull();
  expect(await downloadCsv()).toBe(`"api","stdout","fixture UTC","'=quoted ""value"", next"`);
  const search = screen.getByPlaceholderText(/Search log messages/);
  fireEvent.change(search, { target: { value: '[' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(screen.getByText(/valid log search expression/)).toBeTruthy();
});

test('log batches preserve order, focus and full-result selection, export and search', async () => {
  const stdout = Array.from({ length: 102 }, (_, i) => ({ containerName: 'api', timeStamp: 'fixture', logMsg: 'message-' + (i + 1) }));
  renderDocketeer(<ProcessLogs />, {
    containers: { runningList: [{ ID: 'a', Names: 'api' }], stoppedList: [] },
    logs: { searchWord: '', containerLogs: { stdout, stderr: [] } },
  });
  expect(screen.getAllByText(/^message-/).map(node => node.textContent)).toEqual(stdout.slice(-100).reverse().map(row => row.logMsg));
  fireEvent.click(screen.getByLabelText('Export log entry 102'));
  const csv = await downloadCsv();
  expect(csv.split('\r\n')).toHaveLength(101);
  expect(csv).toContain('"message-1"');
  expect(csv).not.toContain('"message-102"');
  fireEvent.click(screen.getByLabelText('Select all'));
  fireEvent.click(screen.getByLabelText('Select all'));
  fireEvent.click(screen.getByRole('button', { name: /Show more logs/ }));
  expect(document.activeElement).toBe(screen.getByLabelText('Export log entry 2'));
  expect(screen.getByLabelText('Export log entry 1').checked).toBe(false);
  expect(screen.queryByRole('button', { name: /Show more logs/ })).toBeNull();
  const search = screen.getByLabelText('Search log messages');
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(screen.queryByText('message-1')).toBeNull();
  fireEvent.change(search, { target: { value: '^message-1$' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(screen.getByText('message-1')).toBeTruthy();
  expect(screen.queryByText('message-102')).toBeNull();
});
