const { ScanResults } = require('../../../backend/controllers/osv/results');
const maxAge = 15 * 60000;

let store;
beforeEach(() => { jest.useFakeTimers(); store = new ScanResults(); });
afterEach(() => { store.clear(); jest.useRealTimers(); });
const scan = (id, pkg = 'small') => ({ scanId: id, timeStamp: 'now', everything: [{ Package: pkg, Severity: 'Low' }],
  vulnerabilites: { Low: 1 }, saved: false });
const put = (id, pkg, expires = Infinity) => store.put(id, 'context', scan(id, pkg), expires);
const get = id => store.get(id, 'context');

test('hits are isolated copies and another process starts cold', () => {
  expect(get('a')).toBeUndefined();
  put('a');
  get('a').everything.length = 0;
  expect(get('a')).toEqual(scan('a'));
  expect(store.get('a', 'changed')).toBeUndefined();
  expect(new ScanResults().get('a', 'context')).toBeUndefined();
});

test('64 entries use least recently read order', () => {
  for (let i = 0; i < 64; i++) put(String(i));
  expect(get('0')).toBeDefined();
  put('64');
  expect(get('1')).toBeUndefined();
  expect(get('0')).toBeDefined();
});

test('aggregate UTF-8 bytes evict before the count limit', () => {
  const pkg = '界'.repeat(340000);
  for (let i = 0; i < 17; i++) put(String(i), pkg);
  expect(get('0')).toBeUndefined();
  expect(get('1')).toBeDefined();
  expect(get('16')).toBeDefined();
});

test('oversized replacement drops its predecessor and leaves other revisions intact', () => {
  put('x'); put('y'); put('x', '界'.repeat(350000));
  expect(get('x')).toBeUndefined();
  expect(get('y')).toBeDefined();
  store.forget('y');
  expect(get('y')).toBeUndefined();
});

test('allocation failure bypasses retention', () => {
  const allocate = jest.spyOn(Buffer, 'from').mockImplementationOnce(() => { throw new RangeError('allocation failed'); });
  try { put('x'); } finally { allocate.mockRestore(); }
  expect(get('x')).toBeUndefined();
});

test('a single timer releases deadlines without another request and shutdown clears it', () => {
  put('a', 'short', Date.now() + 5); put('b');
  expect(jest.getTimerCount()).toBe(1);
  jest.advanceTimersByTime(5);
  expect(get('a')).toBeUndefined();
  expect(get('b')).toBeDefined();
  jest.advanceTimersByTime(maxAge - 5);
  expect(jest.getTimerCount()).toBe(0);
  expect(get('b')).toBeUndefined();
  put('c');
  store.clear();
  expect(jest.getTimerCount()).toBe(0);
});

test('only resident members of the last confirmed batch receive its hint', () => {
  put('a'); put('b');
  store.acknowledge([{ scanId: 'a' }, { scanId: 'evicted' }, {}]);
  expect(get('a')).toMatchObject({ saved: true, savedCount: 3 });
  store.acknowledge([{ scanId: 'b' }]);
  expect(get('a').saved).toBe(false);
  expect(get('b')).toMatchObject({ saved: true, savedCount: 1 });
});
