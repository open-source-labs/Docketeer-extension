const fs = jest.requireActual('node:fs');
const { dirname } = require('node:path');
const { createBrowserCredential } = require('../../../backend/browserCredential');
const { createApp } = require('../../../backend/app');
const { serve } = require('../support/route-server.cjs');

// Permit only the new per-instance token file. Other filesystem writes remain blocked.
let write, first, second;
beforeAll(() => {
  write = jest.spyOn(require('node:fs'), 'writeFileSync').mockImplementation((path, data, options) => {
    if (!/^\/tmp\/docketeer-browser-[a-zA-Z0-9]+\/\.env\.docketeer-token$/.test(path) || options.flag !== 'wx') {
      throw new Error('Unexpected fixture write');
    }
    fs.writeFileSync(path, data, options);
  });
  first = createBrowserCredential();
  second = createBrowserCredential();
});
const request = serve(() => createApp(true, second.token), true);
afterAll(() => { first?.remove(); second?.remove(); write.mockRestore(); });

test('each startup writes a new private credential readable by its owner', () => {
  expect(first.path === second.path || first.token === second.token).toBe(false);
  expect(fs.statSync(dirname(second.path)).mode & 0o777).toBe(0o700);
  expect(fs.statSync(second.path).mode & 0o777).toBe(0o600);
  expect(fs.readFileSync(second.path, 'utf8').trim() === second.token).toBe(true);
});

test('a restarted backend rejects the earlier token and accepts its own', async () => {
  const check = value => request('POST', '/api/session', undefined, { Host: 'localhost:3000', Authorization: 'Bearer ' + value });
  expect((await check(first.token)).status).toBe(401);
  expect((await check(second.token)).status).toBe(204);
});

test('cleanup removes this instance’s token and directory', () => {
  const temporary = createBrowserCredential();
  temporary.remove();
  expect(fs.existsSync(dirname(temporary.path))).toBe(false);
  expect(fs.existsSync(second.path)).toBe(true);
});
