let native, send;
const original = process.env;

beforeEach(() => {
  process.env = {...original, DOCKETEER_EMAIL_ALERTS:'true'};
  jest.useFakeTimers();
  send = jest.fn().mockResolvedValue(true);
  jest.isolateModules(() => {
    jest.doMock('../../../backend/services/alertDelivery', () => ({deliver:send}));
    native = require('../../../backend/services/nativeAlerts');
  });
});
afterEach(() => { process.env = original; jest.useRealTimers(); });

const rows = [{values:{cpu:160},health:'unhealthy'},{values:{cpu:40},health:'none'}];
const vm = {cpuCount:4,memoryTotal:10000,memoryAvailable:996};
const capacity = {used:'8500',total:'10000',available:'1250',reserved:'250'};
const sample = cpu => ({cpu,memory:null,disk:null,health:null});

test('CPU, health, rounded memory and capacity use independent trustworthy sources', () => {
  expect(native.nativeReadings(rows,true,vm,capacity)).toEqual({cpu:50,memory:90,disk:85,health:1});
  expect(native.nativeReadings(rows,false,vm,null)).toEqual({cpu:null,memory:90,disk:null,health:null});
  expect(native.nativeReadings([],true,vm,null)).toEqual({cpu:0,memory:90,disk:null,health:0});
  expect(native.nativeReadings([{values:{cpu:null},health:'unknown'}],true,null,null)).toEqual(sample(null));
});

test('local rules run without email opt-in and stale data becomes unavailable', async () => {
  delete process.env.DOCKETEER_EMAIL_ALERTS;
  await native.evaluateNative(sample(99),Date.now(),new AbortController().signal);
  expect(native.alertReport()).toMatchObject({email:false,readings:{cpu:99}});
  expect(send).not.toHaveBeenCalled();
  jest.advanceTimersByTime(90001);
  expect(native.alertReport().readings.cpu).toBeNull();
});

test('native opt-in preserves strict threshold, successful cooldown, retry and valid recovery', async () => {
  const controller = new AbortController();
  const check = value => native.evaluateNative(sample(value),Date.now(),controller.signal);
  await check(80);
  expect(send).not.toHaveBeenCalled();
  send.mockResolvedValueOnce(false);
  await check(81); await check(81); await check(null); await check(82);
  expect(send).toHaveBeenCalledTimes(2);
  jest.advanceTimersByTime(15*60000);
  await check(82);
  expect(send).toHaveBeenCalledTimes(3);
  await check(80); await check(83);
  expect(send).toHaveBeenCalledTimes(4);
  controller.abort();
  jest.advanceTimersByTime(15*60000);
  await check(99);
  expect(send).toHaveBeenCalledTimes(4);
});
