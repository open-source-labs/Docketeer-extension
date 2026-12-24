import { dataDirectory as dir } from '../db/dataDirectory';
import { constants } from 'node:fs';
import { open, readFile, statfs } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { DataCapacity } from '../contracts/dataCapacity';

const directory = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
// ext2/3/4, XFS, Btrfs, ZFS and F2FS. Unknown, network, RAM and overlay
// filesystems have no qualified capacity source for the persistent database.
const localFilesystems = new Set([0xef53n, 0x58465342n, 0x9123683en, 0x2fc12fc1n, 0xf2f52010n]);
async function mountId(fd: number) {
  const info = await readFile('/proc/self/fdinfo/' + fd, 'utf8');
  return /^mnt_id:\s*(\d+)$/m.exec(info)?.[1];
}

export async function dataCapacity(): Promise<DataCapacity | null> {
  if (process.platform !== 'linux') return null;
  try {
    await using parent = await open(dirname(dir), directory);
    await using volume = await open(dir, directory);
    const [parentId, id] = await Promise.all([mountId(parent.fd), mountId(volume.fd)]);
    if (!parentId || !id || parentId === id) return null;
    const s = await statfs('/proc/self/fd/' + volume.fd, { bigint: true });
    if (!localFilesystems.has(BigInt.asUintN(32, s.type)) || s.bsize <= 0n ||
        s.blocks <= 0n || s.bfree > s.blocks || s.bavail > s.bfree || s.bavail < 0n) return null;
    return { total: String(s.blocks * s.bsize), used: String((s.blocks - s.bfree) * s.bsize),
      available: String(s.bavail * s.bsize), reserved: String((s.bfree - s.bavail) * s.bsize) };
  } catch {
    return null;
  }
}
