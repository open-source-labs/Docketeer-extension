const { createApp } = require('../../../backend/app');
const { serve } = require('../support/route-server.cjs');
const { EventEmitter } = require('node:events');

describe.each([
  ['default release', undefined, undefined, 404],
  ['production with development status', 'development', 'production', 404],
  ['development', 'development', 'development', 200],
])('CPU stress in %s', (_name, status, nodeEnv, expected) => {
  let registered;
  let handler;
  const request = serve(() => {
    const previous = { STATUS: process.env.STATUS, NODE_ENV: process.env.NODE_ENV };
    function set(name, value) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    const post = jest.spyOn(require('express').application, 'post');
    try {
      set('STATUS', status);
      set('NODE_ENV', nodeEnv);
      const app = createApp();
      registered = post.mock.calls.some(([path]) => path === '/api/test/cpu-stress');
      if (registered) handler = post.mock.calls.find(([path]) => path === '/api/test/cpu-stress').at(-1);
      return app;
    } finally {
      post.mockRestore();
      for (const [name, value] of Object.entries(previous)) set(name, value);
    }
  });
  if (expected === 200) {
    test('only one stress request runs and closing it cancels scheduled work', () => {
      jest.useFakeTimers();
      const response = () => Object.assign(new EventEmitter(), { status: jest.fn().mockReturnThis(), json: jest.fn() });
      try {
        const active = response();
        const other = response();
        handler({ query: { duration: '300' } }, active);
        handler({ query: { duration: '0' } }, other);
        expect(other.status).toHaveBeenCalledWith(429);
        expect(jest.getTimerCount()).toBe(1);
        active.emit('close');
        expect(jest.getTimerCount()).toBe(0);
        handler({ query: { duration: '0' } }, other);
        jest.runOnlyPendingTimers();
        expect(other.json).toHaveBeenLastCalledWith({ message: 'CPU stress test completed after 0 seconds' });
        other.emit('close');
      } finally {
        jest.useRealTimers();
      }
    });
    test('unexpected stress request bodies are rejected', async () => {
      expect((await request('POST', '/api/test/cpu-stress?duration=0', { parallel: true })).status).toBe(400);
    });
    test.each(['-1', '301', '1e2'])('rejects invalid stress duration %s', async duration => {
      expect((await request('POST', '/api/test/cpu-stress?duration=' + duration)).status).toBe(400);
    });
  }
  test('preserves route availability', async () => {
    // A zero duration finishes immediately without generating load.
    const response = await request('POST', '/api/test/cpu-stress?duration=0');
    expect(registered).toBe(expected === 200);
    expect(response.status).toBe(expected);
    expect(JSON.parse(response.text)).toEqual(expected === 404
      ? { error: 'Endpoint does not exist' }
      : { message: 'CPU stress test completed after 0 seconds' });
  });
});
