test('slow sweeps rotate under the time budget and preserve pairs for rates', async () => {
  jest.useFakeTimers();
  try {
    await jest.isolateModulesAsync(async () => {
      const ids = Array.from({ length: 6 }, (_, i) => i.toString(16).padStart(64, '0'));
      const save = jest.fn();
      jest.doMock('../../../backend/db/history', () => ({ saveObservations: save }));
      jest.doMock('../../../backend/controllers/docker/inventory', () => ({
        containerIdentities: async () => ids.map(id => ({ id, name: id })),
      }));
      jest.doMock('../../../backend/controllers/docker/lifecycle', () => ({ lifecycleWindow: async () => [] }));
      jest.doMock('../../../backend/controllers/docker/containerSample', () => ({
        readHistoryFrame: async (_owner, _id, last) => {
          await new Promise(resolve => setTimeout(resolve, 15000));
          const time = Date.now();
          return { frame: { time, started: 'same execution', io: {} }, elapsed: last ? time - last.time : 0,
            health: 'none', values: { cpu: last ? 12 : null } };
        },
      }));
      jest.doMock('../../../backend/services/linuxResources', () => ({
        readLinuxHistory: async () => ({ vm: null, row: null, interfaces: new Map() }),
      }));
      jest.doMock('../../../backend/services/dataCapacity', () => ({ dataCapacity: async () => null }));
      const history = require('../../../backend/services/containerHistory');
      history.startContainerHistory();
      await jest.advanceTimersByTimeAsync(211000);
      await history.stopContainerHistory();
      const batches = save.mock.calls.map(([rows]) => rows);
      expect(batches).toHaveLength(4);
      expect(batches.map(rows => rows.map(row => row.id))).toEqual([
        ids.slice(0, 4), ids.slice(0, 4), [ids[4], ids[5], ids[0], ids[1]], [ids[4], ids[5], ids[0], ids[1]],
      ]);
      expect(batches[2].slice(0, 2).every(row => row.values.cpu === null)).toBe(true);
      expect(batches[3].every(row => row.values.cpu === 12)).toBe(true);
      expect(history.collectionStatus()).toMatchObject({ state: 'partial', running: 6, attempted: 4 });
      expect(history.currentObservations()).toBeNull();
    });
  } finally {
    jest.useRealTimers();
  }
});
