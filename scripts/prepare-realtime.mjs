import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
// Build the small official wal2json plugin without installing a compiler in the DB.
export function prepareRealtime() {
  const run = (args) => execFileSync('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    run(['exec', 'kashflow-db', 'test', '-f', '/usr/local/lib/postgresql/wal2json.so']);
    return;
  } catch {}
  const dir = path.resolve('.cache/wal2json');
  mkdirSync(dir, { recursive: true });
  const source = path.join(dir, 'wal2json.c');
  if (!existsSync(source))
    execFileSync(
      'curl',
      [
        '--fail',
        '--silent',
        '--show-error',
        '--location',
        'https://raw.githubusercontent.com/eulerto/wal2json/wal2json_2_6/wal2json.c',
        '--output',
        source,
      ],
      { stdio: 'pipe' },
    );
  const expected = '6f8c375379e629d82c618e6150583a50144dde1417c64e9d1c20e873cf9e8e32';
  if (createHash('sha256').update(readFileSync(source)).digest('hex') !== expected)
    throw new Error('wal2json source checksum mismatch');
  if (!existsSync(path.join(dir, 'include')))
    run(['cp', 'kashflow-db:/usr/local/include/postgresql', path.join(dir, 'include')]);
  const image =
    'frolvlad/alpine-gxx@sha256:3463a8c9b38ceef975b4107d7300d0c23311651a8c5177e89d5d8883e405135d';
  run([
    'run',
    '--rm',
    '--network',
    'none',
    '--mount',
    `type=bind,source=${dir},destination=/build`,
    '--workdir',
    '/build',
    image,
    'gcc',
    '-fPIC',
    '-shared',
    '-O2',
    '-I/build/include/server',
    '-I/build/include/internal',
    '-I/build/include',
    'wal2json.c',
    '-o',
    'wal2json.so',
  ]);
  run(['cp', path.join(dir, 'wal2json.so'), 'kashflow-db:/usr/local/lib/postgresql/wal2json.so']);
  console.log('Realtime PostgreSQL 확장 준비 완료');
}
