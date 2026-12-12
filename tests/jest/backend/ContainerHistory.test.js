test('a failed history write still reports disk pressure and blocks snapshots until recovery', async () => {
  jest.useFakeTimers();
  const original = process.env;
  process.env = { ...original, DOCKETEER_EMAIL_ALERTS: 'true' };
  try {
    await jest.isolateModulesAsync(async () => {
      const save = jest.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(undefined);
      const deliver = jest.fn().mockResolvedValue(true);
      jest.doMock('../../../backend/db/history', () => ({ saveObservations: save }));
      jest.doMock('../../../backend/controllers/docker/inventory', () => ({ containerIdentities: async () => [] }));
      jest.doMock('../../../backend/services/linuxResources', () => ({
        readLinuxHistory: async () => ({ vm: null, row: null, interfaces: new Map() }),
      }));
      jest.doMock('../../../backend/services/dataCapacity', () => ({
        dataCapacity: async () => ({ total: '1000', used: '990', available: '10', reserved: '0' }),
      }));
      jest.doMock('../../../backend/services/alertDelivery', () => ({ deliver }));
      const history = require('../../../backend/services/containerHistory');
      const { alertReport } = require('../../../backend/services/nativeAlerts');
      history.startContainerHistory();
      await jest.advanceTimersByTimeAsync(1000);
      expect(history.collectionStatus().state).toBe('unavailable');
      expect(history.currentObservations()).toBeNull();
      expect(alertReport()).toMatchObject({ readings: { disk: 99 } });
      expect(deliver).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(120000);
      expect(history.collectionStatus().state).toBe('current');
      expect(history.currentObservations()).toMatchObject({ rows: [] });
      expect(deliver).toHaveBeenCalledTimes(1);
      await history.stopContainerHistory();
    });
  } finally {
    process.env = original;
    jest.useRealTimers();
  }
});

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
