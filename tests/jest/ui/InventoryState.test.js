jest.mock('../../../ui/src/models/ddClientRequest', () => ({ ddClientRequest: jest.fn() }));
const { createDocketeerStore } = require('../../../ui/src/store');
const { ddClientRequest } = require('../../../ui/src/models/ddClientRequest');

beforeEach(() => ddClientRequest.mockReset());

test('stores start with independent inventory', () => {
  const first = createDocketeerStore();
  first.actions.setSearchWord('fixture');
  expect(createDocketeerStore().getState().logs.searchWord).toBe('');
});

test.each(['running', 'stopped'])('%s inventory is published after a successful read', async kind => {
  const rows = [{ ID: '123', Names: 'worker' }];
  ddClientRequest.mockResolvedValue(rows);
  const store = createDocketeerStore();
  if (kind === 'running') await store.actions.fetchRunningContainers();
  else await store.actions.fetchStoppedContainers();
  expect(store.getState().containers[kind + 'List']).toEqual(rows);
});

test('removing a stopped container preserves the others', () => {
  const store = createDocketeerStore({ containers: { runningList: [], stoppedList: [{ ID: 'a' }, { ID: 'b' }] } });
  store.actions.removeContainer('a');
  expect(store.getState().containers.stoppedList).toEqual([{ ID: 'b' }]);
});

test('a failed read preserves the last rows and a successful retry clears the failure', async () => {
  const row = { ID: 'worker', Names: 'saved-worker' };
  const store = createDocketeerStore({ containers: { runningList: [], stoppedList: [row] } });
  ddClientRequest.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
  await expect(store.actions.fetchStoppedContainers()).rejects.toThrow();
  expect(store.getState().containers).toMatchObject({ stoppedList: [row], stoppedStatus: 'unavailable' });
  await store.actions.fetchStoppedContainers();
  expect(store.getState().containers).toMatchObject({ stoppedList: [], stoppedStatus: 'ready' });
});

test('fetchImages replaces the initially empty inventory', async () => {
  const store = createDocketeerStore();
  expect(store.getState().images.imagesList).toEqual([]);
  const rows = [{ ID: '1', Repository: 'worker', Tag: 'one' }, { ID: '2', Repository: 'worker', Tag: 'two' }];
  ddClientRequest.mockResolvedValueOnce(rows);
  await store.actions.fetchImages();
  expect(store.getState().images.imagesList).toEqual(rows);
});

test('a delayed image inventory cannot restore a removed image or another tag for the same ID', async () => {
  const rows = [{ ID: 'keep' }, { ID: 'remove', Tag: 'first' }, { ID: 'remove', Tag: 'second' }];
  const store = createDocketeerStore({ images: { imagesList: rows, isSaved: true } });
  const read = Promise.withResolvers();
  ddClientRequest.mockReturnValueOnce(read.promise);
  const refresh = store.actions.fetchImages();
  store.actions.deleteImage('remove');
  read.resolve(rows.map(row => ({ Repository: 'worker', Tag: 'latest', ...row })));
  await refresh;
  expect(store.getState().images.imagesList).toEqual([{ ID: 'keep' }]);
  expect(store.getState().images.isSaved).toBe(false);
});

test('aborting an ignored network request discards its eventual response', async () => {
  const store = createDocketeerStore();
  const read = Promise.withResolvers();
  ddClientRequest.mockReturnValueOnce(read.promise);
  const controller = new AbortController();
  const pending = store.actions.fetchNetworkAndContainer(controller.signal);
  controller.abort();
  expect(store.getState().networks.requestId).toBeUndefined();
  read.resolve([{ networkId: 'a'.repeat(64), networkName: 'late', containers: [] }]);
  await pending;
  expect(store.getState().networks.networkContainerList).toEqual([]);
});
