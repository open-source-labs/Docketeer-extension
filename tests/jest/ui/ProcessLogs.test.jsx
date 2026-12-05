import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { removeContainer } from '../../../ui/src/reducers/containerReducer';
import ProcessLogs from '../../../ui/src/components/ProcessLogs/ProcessLogs';
import Alert from '../../../ui/src/components/Alert/Alert';
import { renderDocketeer, desktopRequest } from '../support/ui-fixture';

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
  act(() => { store.dispatch(removeContainer('b')); });
  expect(screen.queryByText('removed')).toBeNull();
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
    expect(await contents).toBe(`"api","stdout","fixture UTC","'=quoted ""value"", next"`);
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:http://localhost/logs'));
  } finally {
    click.mockRestore();
    delete URL.createObjectURL;
    delete URL.revokeObjectURL;
  }
  const search = screen.getByPlaceholderText(/Search log messages/);
  fireEvent.change(search, { target: { value: '[' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(screen.getByText(/valid log search expression/)).toBeTruthy();
});
