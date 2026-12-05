const { projectWritableLayer } = require('../../../backend/controllers/docker/writableLayer');
const id = 'b'.repeat(64);
const size = field => projectWritableLayer(Buffer.from(`{"Id":"${id}"${field}}`), id).bytes;
test('Engine size is an exact int64 observation, including measured zero', () => {
  expect(size(',"SizeRw":0')).toBe('0');
  expect(size(',"SizeRw":9007199254740993')).toBe('9007199254740993');
  for (const field of ['', ',"SizeRootFs":100', ',"SizeRw":-1', ',"SizeRw":null', ',"SizeRw":"0"', ',"SizeRw":9223372036854775808'])
    expect(size(field)).toBeNull();
  expect(() => projectWritableLayer(Buffer.from('{"Id":"other","SizeRw":3}'), id)).toThrow();
});
