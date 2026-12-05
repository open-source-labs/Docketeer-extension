const { removeVolume, default: volumes } = require('../../../ui/src/reducers/volumeReducer');
const { deleteImage, default: images } = require('../../../ui/src/reducers/imageReducer');

test.each(['first', 'middle', 'last'])('deleting image %s preserves order and identity', id => {
  const imagesList = ['first', 'middle', 'last'].map(ID => ({ ID }));
  const state = { imagesList };
  const next = images(state, deleteImage(id));
  const keep = imagesList.filter(image => image.ID !== id);
  expect(next.imagesList).toHaveLength(2);
  keep.forEach((image, index) => expect(next.imagesList[index]).toBe(image));
  expect(imagesList).toHaveLength(3);
  expect(images(next, deleteImage(id))).toBe(next);
});

test.each(['first', 'middle', 'last'])('deleting volume %s preserves other rows and their membership', name => {
  const inventory = ['first', 'middle', 'last'].map(Name => ({
    Name, Driver: 'local', containers: [{ Names: Name + '-worker' }],
  }));
  const next = volumes({ inventory }, removeVolume(name));
  const keep = inventory.filter(row => row.Name !== name);
  expect(next.inventory).toHaveLength(2);
  keep.forEach((row, index) => expect(next.inventory[index]).toBe(row));
  expect(inventory).toHaveLength(3);
  expect(volumes(next, removeVolume(name))).toBe(next);
});

test('removing unknown resources from empty state is a no-op', () => {
  const emptyImages = images(undefined, { type: 'init' });
  const emptyVolumes = volumes(undefined, { type: 'init' });
  expect(images(emptyImages, deleteImage('missing'))).toBe(emptyImages);
  expect(volumes(emptyVolumes, removeVolume('missing'))).toBe(emptyVolumes);
});
