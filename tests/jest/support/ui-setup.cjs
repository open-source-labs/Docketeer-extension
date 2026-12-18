const { TextEncoder, TextDecoder } = require('node:util');
Object.assign(globalThis, { TextEncoder, TextDecoder });
jest.mock('@docker/extension-api-client', () => ({ createDockerDesktopClient: jest.fn() }), { virtual: true });

beforeEach(() => {
  globalThis.fetch = jest.fn(() => { throw new Error('Unexpected browser fetch in offline test'); });
});

// jsdom has the dialog element but does not implement its modal lifecycle.
const invokers = new WeakMap();
HTMLDialogElement.prototype.showModal = function () {
  invokers.set(this, document.activeElement);
  this.open = true;
  this.querySelector('button:not(:disabled), input:not(:disabled), select:not(:disabled)')?.focus();
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
  invokers.get(this)?.focus();
  invokers.delete(this);
};
