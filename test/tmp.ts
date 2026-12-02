import { afterAll } from 'bun:test';
import { lstatSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beginValidation, removeTree } from '../immune/validation';

// Admission happens in preload, before test modules make any fixtures. Cleanup
// is synchronous: neither the runner nor a later run can outrun #150's remover.
// Bun rewrites process.argv to name the current test file even during discovery.
// Admit as focused only an explicit file path, optionally with one name filter.
function focused(): boolean {
  try {
    const [, command, file, ...rest] = readFileSync('/proc/self/cmdline', 'utf8').split('\0').slice(0, -1);
    return command === 'test' && !!file && /^(?:\.\/|\/|test\/).+\.test\.[jt]sx?$/.test(file)
      && lstatSync(file).isFile() && (!rest.length || (rest.length === 2 && ['-t', '--test-name-pattern'].includes(rest[0]!)));
  } catch { return false; }
}
function smallRun() {
  const dir = mkdtempSync(join(tmpdir(), 'focused-test-'));
  const original = lstatSync(dir, { bigint: true });
  return { dir, finish() {
    const now = lstatSync(dir, { bigint: true, throwIfNoEntry: false });
    if (!now) return;
    if (now.dev !== original.dev || now.ino !== original.ino) throw new Error('focused scratch replaced');
    removeTree(dir);
    if (lstatSync(dir, { throwIfNoEntry: false })) throw new Error('focused scratch survived');
  } };
}
const run = focused() ? smallRun() : beginValidation();
for (const name of ['TMPDIR', 'TMP', 'TEMP']) process.env[name] = run.dir;
const signals = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 } as const;
for (const [signal, status] of Object.entries(signals)) {
  process.on(signal, () => {
    // A supervisor under test owns this signal while it is running.
    if (process.listenerCount(signal) > 1) return;
    run.finish(); process.exit(status);
  });
}
afterAll(run.finish);
