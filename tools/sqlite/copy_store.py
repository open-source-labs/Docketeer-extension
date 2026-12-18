"""Back up or restore one modern Docketeer database to a new private file."""
import argparse
from contextlib import closing
import os
from pathlib import Path
import sqlite3
import stat
import tempfile

STORES = {
    'history.sqlite': {(1146376777, 1), (1146376777, 2)},
    'monitoring.sqlite': {(1146375501, 1), (1146375501, 2)},
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def copy_store(source, destination):
    require(source.name in STORES and destination.name == source.name, 'Use the original database filename')
    parent = destination.parent
    for directory in (source.parent, parent):
        info = directory.lstat()
        require(stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid() and not info.st_mode & 0o077,
                'Use owned private source and destination directories')
    for suffix in ('', '-wal', '-shm', '-journal'):
        entry = Path(str(source) + suffix)
        if suffix and not os.path.lexists(entry):
            continue
        info = entry.lstat()
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == os.getuid()
                and not info.st_mode & 0o077, 'Use private regular source files')

    def require_new():
        for suffix in ('', '-wal', '-shm', '-journal'):
            require(not os.path.lexists(str(destination) + suffix), 'Destination and companion paths must be new')

    require_new()
    with closing(sqlite3.connect(source.resolve().as_uri() + '?mode=ro', uri=True)) as db:
        db.execute('PRAGMA trusted_schema=OFF')
        db.execute('BEGIN')
        identity = tuple(db.execute('PRAGMA ' + key).fetchone()[0] for key in ('application_id', 'user_version'))
        require(identity in STORES[source.name], 'Unsupported Docketeer database')
        with tempfile.TemporaryDirectory(dir=parent) as temp:
            staged = Path(temp) / 'copy'
            staged.touch(mode=0o600, exist_ok=False)
            with closing(sqlite3.connect(staged)) as out:
                db.backup(out)
                out.execute('PRAGMA trusted_schema=OFF')
                require(out.execute('PRAGMA journal_mode=DELETE').fetchone() == ('delete',), 'Backup is not standalone')
                require(out.execute('PRAGMA integrity_check').fetchall() == [('ok',)], 'Invalid SQLite snapshot')
            with staged.open('rb') as file:
                os.fsync(file.fileno())
            require_new()
            os.link(staged, destination)
    directory = os.open(parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('new_destination', type=Path)
    args = parser.parse_args()
    copy_store(args.source, args.new_destination)
