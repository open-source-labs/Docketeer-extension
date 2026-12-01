const { TextEncoder, TextDecoder } = require('node:util');
Object.assign(globalThis, { TextEncoder, TextDecoder });
jest.mock('@docker/extension-api-client', () => ({ createDockerDesktopClient: jest.fn() }), { virtual: true });

beforeEach(() => {
  globalThis.fetch = jest.fn(() => { throw new Error('Unexpected browser fetch in offline test'); });
});
