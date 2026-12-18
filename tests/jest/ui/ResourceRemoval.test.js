const { createDocketeerStore } = require('../../../ui/src/store');

test.each(['first', 'middle', 'last'])('deleting image %s preserves order and identity', id => {
  const imagesList = ['first', 'middle', 'last'].map(ID => ({ ID }));
  const store = createDocketeerStore({ images: { imagesList } });
  store.actions.deleteImage(id);
  const next = store.getState().images;
  const keep = imagesList.filter(image => image.ID !== id);
  expect(next.imagesList).toHaveLength(2);
  keep.forEach((image, index) => expect(next.imagesList[index]).toBe(image));
  expect(imagesList).toHaveLength(3);
  store.actions.deleteImage(id);
  expect(store.getState().images).toBe(next);
});

test.each(['first', 'middle', 'last'])('deleting volume %s preserves other rows and their membership', name => {
  const inventory = ['first', 'middle', 'last'].map(Name => ({
    Name, Driver: 'local', containers: [{ Names: Name + '-worker' }],
  }));
  const store = createDocketeerStore({ volumes: { inventory } });
  store.actions.removeVolume(name);
  const next = store.getState().volumes;
  const keep = inventory.filter(row => row.Name !== name);
  expect(next.inventory).toHaveLength(2);
  keep.forEach((row, index) => expect(next.inventory[index]).toBe(row));
  expect(inventory).toHaveLength(3);
  store.actions.removeVolume(name);
  expect(store.getState().volumes).toBe(next);
});

test('removing unknown resources from empty state is a no-op', () => {
  const store = createDocketeerStore();
  const before = store.getState();
  store.actions.deleteImage('missing');
  store.actions.removeVolume('missing');
  expect(store.getState()).toBe(before);
});
