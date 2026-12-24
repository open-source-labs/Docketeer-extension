const { EventEmitter } = require('node:events');
const modulePath = '../../../backend/controllers/operation';
const { runOperation } = require(modulePath);

// An Engine operation releases its slot only when the socket or job acknowledges completion.
function start(owner = new EventEmitter(), scanner = false, run = runOperation) {
  const job = { owner, finish: null, work: null };
  job.result = run(owner, 120_000, scanner, (work, finish) => { Object.assign(job, { work, finish }); });
  return job;
}
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test.each([['close', 499], ['timeout', 504], ['size', 502]])('%s aborts active work and removes listeners on completion', async (cause, status) => {
  const job = start();
  if (cause === 'close') job.owner.emit('close');
  if (cause === 'timeout') jest.advanceTimersByTime(120_000);
  if (cause === 'size') job.work.account(16 * 1024 * 1024 + 1);
  expect(job.work.signal.aborted).toBe(true);
  job.finish(null);
  await expect(job.result).rejects.toMatchObject({ status });
  expect(job.owner.listenerCount('close')).toBe(0);
  expect(jest.getTimerCount()).toBe(0);
});

test('bounds the wait queue and drops cancelled work before dispatch', async () => {
  const active = Array.from({ length: 8 }, () => start());
  const waiting = Array.from({ length: 256 }, () => start());
  const overflow = start();
  await expect(overflow.result).rejects.toMatchObject({ status: 503 });
  expect(overflow.owner.listenerCount('close')).toBe(0);
  for (const job of waiting) job.owner.emit('close');
  await Promise.all(waiting.map(job => expect(job.result).rejects.toMatchObject({ status: 499 })));
  for (const job of active) job.finish(null);
  await Promise.all(active.map(job => job.result));
  expect(waiting.every(job => job.work === null)).toBe(true);
  expect(jest.getTimerCount()).toBe(0);
});

test('limits scanner concurrency and admits interactive requests while scans wait', async () => {
  const [one, two, three, four] = Array.from({ length: 4 }, () => start(new EventEmitter(), 'scan'));
  const interactive = Array.from({ length: 8 }, () => start());
  expect(three.work).toBeNull();
  expect(four.work).toBeNull();
  expect(interactive.every(job => !!job.work)).toBe(true);
  const queued = start();
  const cleanup = start(new EventEmitter(), 'cleanup');
  one.finish(null);
  expect(three.work).toBeTruthy();
  expect(four.work).toBeNull();
  expect(queued.work).toBeNull();
  interactive[0].finish(null);
  expect(cleanup.work).toBeTruthy();
  expect(queued.work).toBeNull();
  cleanup.finish(null);
  expect(queued.work).toBeTruthy();
  queued.finish(null);
  for (const job of interactive.slice(1)) job.finish(null);
  two.finish(null);
  three.finish(null);
  four.finish(null);
  await Promise.all([one,two,three,four,...interactive,queued,cleanup].map(job => job.result));
});

test('time and output budgets accumulate across one request', async () => {
  const first = start();
  first.work.account(8 * 1024 * 1024);
  first.finish(null);
  await first.result;
  const second = start(first.owner);
  second.work.account(8 * 1024 * 1024 + 1);
  second.finish(null);
  await expect(second.result).rejects.toMatchObject({ status: 502 });
  jest.advanceTimersByTime(120_000);
  await expect(start(first.owner).result).rejects.toMatchObject({ status: 504 });
});

test('shutdown drains active work and still admits receipt cleanup', async () => {
  let scheduler;
  jest.isolateModules(() => { scheduler = jest.requireActual(modulePath); });
  const job = start(new EventEmitter(), 'scan', scheduler.runOperation);
  scheduler.cancelCommands();
  expect(job.work.signal.aborted).toBe(true);
  job.finish(null);
  await expect(job.result).rejects.toMatchObject({ status: 503 });
  await expect(start(new EventEmitter(), false, scheduler.runOperation).result).rejects.toMatchObject({ status: 503 });
  const cleanup = start(new EventEmitter(), 'cleanup', scheduler.runOperation);
  cleanup.finish(null);
  await cleanup.result;
});
