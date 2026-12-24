import { closeSync, constants, lstatSync, mkdirSync, openSync } from 'node:fs';
import { dirname } from 'node:path';

export function prepareStoreFile(path: string) {
  const parent = dirname(path);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const dir = lstatSync(parent);
  if (!dir.isDirectory() || dir.uid !== process.getuid?.() || (dir.mode & 0o077)) {
    throw new Error('History requires an owned private directory');
  }
  const existing = lstatSync(path, { throwIfNoEntry: false });
  for (const suffix of ['-wal', '-shm', '-journal']) {
    const companion = lstatSync(path + suffix, { throwIfNoEntry: false });
    if (companion && (!existing || !companion.isFile() || companion.nlink !== 1 ||
        companion.uid !== dir.uid || (companion.mode & 0o077))) throw new Error('Unverified SQLite companion file');
  }
  if (!existing) closeSync(openSync(path, constants.O_CREAT | constants.O_EXCL | constants.O_RDWR | constants.O_NOFOLLOW, 0o600));
  const file = lstatSync(path);
  if (!file.isFile() || file.nlink !== 1 || file.uid !== dir.uid || (file.mode & 0o077)) throw new Error('Invalid history file');
}
