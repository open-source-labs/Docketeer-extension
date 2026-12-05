const { deliver } = require('../../../backend/services/alertDelivery');
const { configureAlerts } = require('../support/alert-fixture.cjs');
const send = () => deliver('queue', 5, 4, new AbortController().signal);
let environment;
beforeEach(() => { environment = configureAlerts(); fetch.mockReset(); });
afterEach(() => { environment.restore(); jest.restoreAllMocks(); });

test('Mailtrap receives the authenticated normalized envelope and a bounded, non-redirecting request', async () => {
  process.env.ALERT_EMAIL_RECIPIENTS = '"On Call, Primary" <team@example.invalid>, another@example.invalid, another@example.invalid';
  fetch.mockResolvedValue({ ok: true });
  await send();
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, options] = fetch.mock.calls[0];
  expect(url).toBe('https://send.api.mailtrap.io/api/send');
  expect(options).toMatchObject({ method: 'POST', redirect: 'error', signal: expect.any(AbortSignal) });
  expect(options.headers.Authorization === 'Bearer ' + process.env.MAILTRAP_TOKEN).toBe(true);
  expect(JSON.parse(options.body)).toMatchObject({ from: { email: 'from@example.invalid', name: 'Fixture' },
    to: [{ email: 'team@example.invalid', name: 'On Call, Primary' }, { email: 'another@example.invalid' }],
    subject: 'Alert: queue threshold exceeded', text: expect.stringContaining('Current value: 5') });
});

test.each([
  ['DOCKETEER_EMAIL_ALERTS', undefined], ['DOCKETEER_EMAIL_ALERTS', 'false'], ['DOCKETEER_EMAIL_ALERTS', '1'],
  ['MAILTRAP_TOKEN', undefined], ['MAILTRAP_TOKEN', 'bad credential'], ['MAILTRAP_SENDER_EMAIL', 'invalid'],
  ['ALERT_EMAIL_RECIPIENTS', undefined], ['ALERT_EMAIL_RECIPIENTS', ''], ['ALERT_EMAIL_RECIPIENTS', 'a@b.invalid,'],
  ['ALERT_EMAIL_RECIPIENTS', 'ok@example.invalid,bad'], ['ALERT_EMAIL_RECIPIENTS', 'ok@example.invalid\r\nBCC: other@example.invalid'],
])('invalid or disabled %s prevents every transport attempt', async (key, value) => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  if (value === undefined) delete process.env[key]; else process.env[key] = value;
  await send();
  expect(fetch).not.toHaveBeenCalled();
});

test('failed delivery reports a scrubbed error and can succeed on the next call', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  fetch.mockRejectedValueOnce(new Error(process.env.MAILTRAP_TOKEN)).mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
  for (let i = 0; i < 3; i++) await send();
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(log.mock.calls).toEqual([['Mailtrap alert delivery failed.'], ['Mailtrap alert delivery failed.']]);
});
