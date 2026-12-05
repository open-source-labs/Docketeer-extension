jest.mock('../../../ui/src/models/ddClientRequest', () => ({ ddClientRequest: jest.fn() }));
const {
  default: containerReducer, fetchRunningContainers, fetchStoppedContainers,
  containerSlice, removeContainer,
} = require('../../../ui/src/reducers/containerReducer');
const { imageSlice, deleteImage, fetchImages } = require('../../../ui/src/reducers/imageReducer');
const { configureStore } = require('@reduxjs/toolkit');
const { ddClientRequest } = require('../../../ui/src/models/ddClientRequest');

describe('Container reducer', () => {
  let initialState;

  beforeEach(() => {
    initialState = {
      imagesList: [],
      runningList: [],
      stoppedList: [],
    };
  })

  describe('Action Types', () => {
    test('Should return initial state if type is invalid', () => {
      expect(containerReducer(initialState, { type: 'FakeActionType' })).toBe(initialState);
    });
  });

  // Testing Asynchronous Redux Thunk calls
  describe('Container Thunks', () => {
    let store;

    beforeEach(() => {
      store = configureStore({
        reducer: {
          containers: containerSlice.reducer,
        },
      });

      // Reset mocks before each test
      ddClientRequest.mockReset();
    });

    test('fetchRunningContainers should fetch and update running containers', async () => {
      const mockContainers = [
        { ID: '123', Names: 'container1' },
        { ID: '456', Names: 'container2' },
      ];
      ddClientRequest.mockResolvedValue(mockContainers);

      await store.dispatch(fetchRunningContainers());

      const state = store.getState();
      expect(state.containers.runningList).toEqual(mockContainers);
    });

    test('fetchStoppedContainers should fetch and update stopped containers', async () => {
      const mockContainer = [{ ID: '789', Names: 'container3' }];
      ddClientRequest.mockResolvedValue(mockContainer);

      await store.dispatch(fetchStoppedContainers());

      const state = store.getState();
      expect(state.containers.stoppedList).toEqual(mockContainer);
    });
  });
  // Synchronous Testing
  describe('containerSlice reducers', () => {

    test('removeContainer should remove a container from stoppedList', () => {
      const startState = {
        ...initialState,
        stoppedList: [
          { ID: '123', Names: 'container1' },
          { ID: '456', Names: 'container2' },
        ],
      };
      const action = removeContainer('123');
      const newState = containerReducer(startState, action);
      expect(newState.stoppedList).toEqual([{ ID: '456', Names: 'container2' }]);
    });

    test('a failed inventory request preserves its last rows and a successful retry clears the failure', () => {
      const row = { ID: 'worker', Names: 'saved-worker' };
      const pending = containerReducer({ ...initialState, stoppedList: [row] }, fetchStoppedContainers.pending('read'));
      const failed = containerReducer(pending, fetchStoppedContainers.rejected(new Error('offline'), 'read'));
      expect(failed.stoppedStatus).toBe('unavailable');
      expect(failed.stoppedList).toEqual([row]);
      const next = containerReducer(failed, fetchStoppedContainers.pending('retry'));
      const recovered = containerReducer(next, fetchStoppedContainers.fulfilled([], 'retry'));
      expect(recovered.stoppedStatus).toBe('ready');
      expect(recovered.stoppedList).toEqual([]);
    });
  });
});

// Image Reducer Tests
describe('Image Reducers', () => {
  let store;
  beforeEach(() => {
    store = configureStore({
      reducer: {
        images: imageSlice.reducer,
      },
    });
  });

  describe('fetch images', () => {
    test('fetchImages replaces the initially empty inventory', async () => {
      expect(store.getState().images.imagesList).toEqual([]);
      const mockImages = [
        { ID: '1', Repository: 'worker', Tag: 'one' },
        { ID: '2', Repository: 'worker', Tag: 'two' },
      ];
      ddClientRequest.mockResolvedValueOnce(mockImages);
      await store.dispatch(fetchImages()).unwrap();
      expect(store.getState().images.imagesList).toEqual(mockImages);
    });
  });
});

test('a delayed image inventory cannot restore a removed image or another tag for the same ID', async () => {
  const rows = [{ ID: 'keep' }, { ID: 'remove', Tag: 'first' }, { ID: 'remove', Tag: 'second' }];
  const store = configureStore({ reducer: imageSlice.reducer, preloadedState: { imagesList: rows, isSaved: true } });
  const read = Promise.withResolvers();
  ddClientRequest.mockReturnValueOnce(read.promise);
  const refresh = store.dispatch(fetchImages());
  store.dispatch(deleteImage('remove'));
  read.resolve(rows.map(row => ({ Repository: 'worker', Tag: 'latest', ...row })));
  await refresh.unwrap();
  expect(store.getState().imagesList).toEqual([{ ID: 'keep' }]);
  expect(store.getState().isSaved).toBe(false);
});
