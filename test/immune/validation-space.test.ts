import { expect, test } from 'bun:test';
import { requireValidationSpace } from '../../immune/validation-space';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeRepo } from '../helpers';

const source = (path: string) => readFileSync(join(import.meta.dir, '../..', path), 'utf8');

test('the measured default admits exactly 20 decimal GB and refuses one byte less', () => {
  requireValidationSpace(20_000_000_000n, undefined);
  expect(() => requireValidationSpace(19_999_999_999n, undefined)).toThrow('requires 20000000000 free bytes');
});

test('positive byte overrides are exact, even above Number.MAX_SAFE_INTEGER', () => {
  requireValidationSpace(1n, '1');
  requireValidationSpace(9007199254740993n, '9007199254740993');
  expect(() => requireValidationSpace(9007199254740992n, '9007199254740993')).toThrow('9007199254740992 available');
});

test('an invalid override is not treated as an unset override', () => {
  for (const bad of ['', '0', '01', '-1', '+1', '1.5', '1e3', ' 1', '1\n', '20GB']) {
    expect(() => requireValidationSpace(20_000_000_000n, bad)).toThrow('TENERAL_VALIDATION_MIN_BYTES');
  }
});

// Exercise Bun discovery and the real preload, not a reconstruction of its argv.
test.skipIf(process.platform !== 'linux')('an exact path, unlike its substring filter, selects only one duplicate suffix', () => {
  const { dir } = makeRepo({
    'bunfig.toml': source('bunfig.toml'), 'test/tmp.ts': source('test/tmp.ts'),
    'immune/validation-space.ts': source('immune/validation-space.ts'),
    'test/a.test.ts': "import { test } from 'bun:test'; test('first', () => {});",
    'other/test/a.test.ts': "import { test } from 'bun:test'; test('second', () => {});",
  });
  const run = (arg: string, minimum: string) => Bun.spawnSync([process.execPath, 'test', arg], {
    cwd: dir, timeout: 5000, env: { ...process.env, TENERAL_VALIDATION_MIN_BYTES: minimum, TENERAL_ADMITTED_TEST_TMP: '1' },
  });
  const filter = 'test/a.test.ts', high = '99999999999999999999';
  const broad = run(filter, '1');
  expect(broad.exitCode).toBe(0);
  expect(broad.stderr.toString()).toContain('2 pass');
  const refused = run(filter, high);
  expect(refused.exitCode).not.toBe(0);
  expect(refused.stderr.toString()).toContain(`requires ${high} free bytes`);
  for (const exact of [`./${filter}`, join(dir, filter)]) {
    const r = run(exact, high);
    expect(r.exitCode).toBe(0);
    expect(r.stderr.toString()).toContain('1 pass');
  }
});
