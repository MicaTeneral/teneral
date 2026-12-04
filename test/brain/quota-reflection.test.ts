import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { library } from './rayforce';

function fixture(phases: string[], lib?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'quota-reflect-'));
  try {
    for (const phase of phases) {
      const args = [join(import.meta.dir, 'fixtures/quota-reflect.mjs'), join(dir, 'journal.jsonl'), phase];
      if (lib) args.push(lib);
      const child = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 15_000 });
      expect(child.stderr).toBe('');
      expect(child.status).toBe(0);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('no worker quota for an unconfigured worker even with a prior observation', () => fixture(['unconfigured']));
test('only fresh exhaustion asks; persisted choice survives restart and crossing the spend cap', () =>
  fixture(['absent', 'available', 'unavailable', 'stale', 'first', 'cap', 'withdraw', 'next']));
test.skipIf(!library)('database-backed spend reaches the agent and /memory without counting cached input twice', () =>
  fixture(['db', 'dbNear'], library!));
