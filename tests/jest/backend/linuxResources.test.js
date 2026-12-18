const { linuxSummary } = require('../../../backend/services/linuxResources');

test('dynamic Linux measurements require matching Engine scope and retain genuine zero', () => {
  const info = { OSType: 'linux', NCPU: 2, KernelVersion: 'fixture', MemTotal: 4096 };
  const stat = 'cpu0 1\ncpu1 2\n', mem = 'MemTotal: 4 kB\nMemAvailable: 0 kB\nSwapTotal: 0 kB\nSwapFree: 0 kB\n';
  const measure = (engine = info, text = mem) => linuxSummary(engine, 'fixture', stat, text, '0.00 0 0', '120.1 0');
  expect(measure()).toEqual({ cpuCount: 2, memoryTotal: 4096, memoryAvailable: 0, swapTotal: 0, swapFree: 0, load1: 0, uptimeSeconds: 120.1 });
  for (const change of [{ KernelVersion: 'other' }, { MemTotal: 8192 }, { NCPU: 1 }]) {
    expect(measure({ ...info, ...change })).toMatchObject({ memoryAvailable: null, swapTotal: null, load1: null, uptimeSeconds: null });
  }
  expect(measure(info, 'MemTotal: 4 kB')).toMatchObject({ memoryAvailable: null, swapTotal: null });
  expect(measure({ ...info, OSType: 'windows' })).toBeNull();
});
