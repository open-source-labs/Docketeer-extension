// Real processes always fail closed. Route tests replace the direct Engine transport.
const blocked = () => { throw new Error('Unexpected external operation in offline test'); };
const childProcess = { exec: blocked, execSync: blocked, execFile: blocked, execFileSync: blocked,
  spawn: jest.fn(blocked), spawnSync: blocked, fork: blocked };
jest.mock('../../../backend/controllers/docker/engine', () => ({
  ...jest.requireActual('../../../backend/controllers/docker/engine'), engineRequest: jest.fn(blocked), inspect: jest.fn(blocked),
}));
jest.mock('../../../backend/controllers/docker/logStream', () => ({
  ...jest.requireActual('../../../backend/controllers/docker/logStream'), readLogs: jest.fn(blocked),
}));
jest.mock('../../../backend/controllers/docker/runImage', () => ({ runImage: jest.fn(blocked) }));
jest.mock('../../../backend/controllers/docker/prune', () => ({ prune: jest.fn(blocked) }));
jest.mock('child_process', () => childProcess);
jest.mock('node:child_process', () => childProcess);

jest.mock('../../../backend/db/history', () => ({
  saveNative: jest.fn(blocked), nativeIndex: jest.fn(blocked), nativeRecord: jest.fn(blocked), onlineScanSummary: jest.fn(blocked),
  openHistory: jest.fn(blocked), closeHistory: jest.fn(blocked),
}));
jest.mock('fs', () => ({ ...jest.requireActual('fs'), readFileSync: blocked, writeFileSync: blocked, unlinkSync: blocked }));
// Configuration route fixtures explicitly opt into a private temporary directory.
jest.mock('node:fs/promises', () => ({ lstat: blocked, readFile: blocked, open: blocked,
  link: blocked, rename: blocked, unlink: blocked }));
globalThis.fetch = jest.fn(blocked);
