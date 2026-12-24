const { EventEmitter } = require('node:events');

test.each([
  ['browser', 'SIGTERM'],
  ['desktop', 'SIGINT'],
  ['browser', 'SIGUSR2'],
  ['browser', 'bind failure'],
])('%s lifecycle handles %s on the selected listener', async (mode, signal) => {
  jest.useFakeTimers();
  try {
    await jest.isolateModulesAsync(async () => {
      const lifecycle = Object.assign(new EventEmitter(), {
        env: { MODE: mode, STATUS: 'development' }, exit: jest.fn(),
      });
      const token = require('node:crypto').randomBytes(32).toString('hex');
      const remove = jest.fn();
      const listen = jest.fn();
      const listener = Object.assign(new EventEmitter(), { close: jest.fn(), closeIdleConnections: jest.fn() });
      listen.mockReturnValue(listener);
      const cancelCommands = jest.fn();
      const collected = Promise.withResolvers();
      const stopContainerHistory = jest.fn(() => collected.promise);
      const started = Promise.withResolvers();
      const startContainerHistory = jest.fn(started.resolve);
      jest.doMock('../../../backend/services/containerHistory', () => ({ startContainerHistory, stopContainerHistory }));
      const createApp = jest.fn(() => ({ listen }));
      const createBrowserCredential = jest.fn(() => ({ token, remove }));
      jest.doMock('process', () => lifecycle);
      const storage = Promise.withResolvers();
      const end = jest.fn(() => storage.promise);
      const scans = Promise.withResolvers();
      const stopScans = jest.fn(() => scans.promise);
      jest.doMock('fs', () => ({ unlinkSync: jest.fn() }));
      jest.doMock('../../../backend/db/history', () => ({ openHistory: jest.fn().mockResolvedValue(), closeHistory: end }));
      jest.doMock('../../../backend/controllers/osv/job', () => ({ recoverAtStartup: jest.fn().mockResolvedValue() }));
      jest.doMock('../../../backend/controllers/osv/scan', () => ({ stopScans }));
      jest.doMock('../../../backend/app', () => ({ createApp }));
      jest.doMock('../../../backend/browserCredential', () => ({ createBrowserCredential }));
      jest.doMock('../../../backend/controllers/operation', () => ({ cancelCommands }));

      require('../../../backend/server');
      await Promise.resolve();
      expect(startContainerHistory).not.toHaveBeenCalled();
      if (signal === 'bind failure') {
        const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
        try {
          const exited = Promise.withResolvers();
          lifecycle.exit.mockImplementation(exited.resolve);
          storage.resolve();
          listener.emit('error', new Error('EADDRINUSE'));
          await expect(exited.promise).resolves.toBe(1);
          expect(end).toHaveBeenCalledTimes(1);
          expect(startContainerHistory).not.toHaveBeenCalled();
          expect(logged).toHaveBeenCalledWith(expect.stringContaining('Backend startup failed'));
        } finally { logged.mockRestore(); }
        return;
      }
      listener.emit('listening');
      await started.promise;
      expect(startContainerHistory).toHaveBeenCalledTimes(1);
      if (mode === 'browser') {
        expect(createApp.mock.calls[0][0]).toBe(true);
        expect(createApp.mock.calls[0][1] === token).toBe(true);
        expect(listen).toHaveBeenCalledWith(3000, '127.0.0.1', expect.any(Function));
      } else {
        expect(createApp).toHaveBeenCalledWith(false, undefined);
        expect(createBrowserCredential).not.toHaveBeenCalled();
        expect(listen).toHaveBeenCalledWith('/run/guest-services/backend.sock', expect.any(Function));
      }

      lifecycle.emit(signal);
      expect(listener.close).toHaveBeenCalledTimes(1);
      expect(cancelCommands).toHaveBeenCalledTimes(1);
      lifecycle.emit(signal);
      lifecycle.emit(signal === 'SIGTERM' ? 'SIGINT' : 'SIGTERM');
      expect(listener.close).toHaveBeenCalledTimes(1);
      const drained = listener.close.mock.calls[0][0]();
      expect(stopScans).toHaveBeenCalledTimes(1);
      expect(stopContainerHistory).toHaveBeenCalledTimes(1);
      expect(end).not.toHaveBeenCalled();
      collected.resolve();
      await Promise.resolve();
      expect(end).not.toHaveBeenCalled();
      scans.resolve();
      await Promise.resolve();
      await Promise.resolve();
      expect(end).toHaveBeenCalledTimes(1);
      expect(lifecycle.exit).not.toHaveBeenCalled();
      storage.resolve();
      await drained;
      expect(lifecycle.exit).toHaveBeenCalledWith(0);
      lifecycle.emit('exit');
      expect(remove).toHaveBeenCalledTimes(mode === 'browser' ? 1 : 0);
    });
  } finally {
    jest.useRealTimers();
  }
});
