import { expect, test } from 'bun:test';
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beginValidation } from '../../immune/validation';

const enough = () => 100_000_000_000n;
function fixture() {
  const parent = mkdtempSync(join(tmpdir(), 'guard-'));
  return { parent, lock: join(parent, 'lock') };
}

test('low space is measured on scratch under the lock, and never starts work', () => {
  const { parent, lock } = fixture();
  expect(() => beginValidation(parent, { lock, available: path => {
    expect(path).toBe(parent);
    expect(existsSync(lock)).toBe(true);
    return enough() - 1n;
  } })).toThrow('100000000000');
  expect(existsSync(lock)).toBe(false);
});

test('release unlinks a closed tree without changing hardlinks, symlink targets or neighbours', () => {
  const { parent, lock } = fixture();
  const sentinel = join(parent, 'foreign');
  writeFileSync(sentinel, 'keep', { mode: 0o400 });
  const run = beginValidation(parent, { lock, available: enough });
  const sub = join(run.dir, 'sub'); mkdirSync(sub);
  linkSync(sentinel, join(sub, 'package')); symlinkSync(parent, join(sub, 'outside'));
  chmodSync(sub, 0o500);
  run.finish();
  expect(existsSync(run.dir)).toBe(false); expect(existsSync(lock)).toBe(false);
  expect(statSync(sentinel).mode & 0o777).toBe(0o400); expect(readFileSync(sentinel, 'utf8')).toBe('keep');
});

test('another process cannot start while the holder is working; TERM removes scratch before release', async () => {
  const { parent, lock } = fixture();
  const marker = join(parent, 'ready');
  const module = join(import.meta.dir, '../../immune/validation.ts');
  const start = `import {beginValidation} from ${JSON.stringify(module)}; const run=beginValidation(${JSON.stringify(parent)}, {lock:${JSON.stringify(lock)},available:()=>100000000000n});`;
  const holder = Bun.spawn([process.execPath, '-e', start + `process.on('SIGTERM',()=>{run.finish();process.exit(0)}); await Bun.write(${JSON.stringify(marker)},run.dir); setInterval(()=>{},1000)`]);
  try {
    for (let i=0;i<200 && !existsSync(marker);i++) await Bun.sleep(10);
    const dir = readFileSync(marker,'utf8');
    const rival = Bun.spawnSync([process.execPath,'-e',start+'run.finish()']);
    expect(rival.exitCode).not.toBe(0); expect(rival.stderr.toString()).toContain('validation lock');
    holder.kill('SIGTERM'); expect(await holder.exited).toBe(0);
    expect(existsSync(dir)).toBe(false); expect(existsSync(lock)).toBe(false);
  } finally { holder.kill(); await holder.exited; }
});

test('private package sealing and failed staging cleanup preserve linked files', async () => {
  const { providePackages } = await import('../../immune/packages');
  const packages = { manifest: '{"dependencies":{"p":"1"}}', lock: '{"packages":{"p":["sha512-AAAA"]}}' };
  const { parent } = fixture();
  const sentinel = join(parent, 'foreign');
  writeFileSync(sentinel, 'keep', { mode: 0o640 });
  for (const code of [1, 0]) {
    const result = await providePackages(parent, packages, { install: async dir => {
      const modules = join(dir, 'node_modules'); mkdirSync(modules);
      linkSync(sentinel, join(modules, 'linked')); symlinkSync(parent, join(modules, 'outside'));
      chmodSync(modules, 0o500);
      // A successful install is still writable until sealed.
      if (!code) chmodSync(modules, 0o700);
      return { code, output: '' };
    } });
    expect(!!result.problem).toBe(!!code);
    expect(statSync(sentinel).mode & 0o777).toBe(0o640);
    if ('dir' in result && result.dir) expect(statSync(join(result.dir, 'node_modules/linked')).mode & 0o777).toBe(0o440);
  }
});

test('offer seed checks run the named commit, not the dirty checkout, without touching a foreign gate', async () => {
  const { runSeedGates } = await import('../../immune/gates');
  const { makeRepo } = await import('../helpers');
  const { dir, seed } = makeRepo({ 'body/value': 'committed' });
  writeFileSync(join(dir, 'body/value'), 'dirty');
  const foreign = join(dir, '.teneral/gate-offer-' + seed.slice(0, 12));
  mkdirSync(foreign, { recursive: true }); writeFileSync(join(foreign, 'sentinel'), 'keep');
  expect(await runSeedGates(dir, seed, [{ gate: 'content', cmd: ['grep', '-qx', 'committed', 'body/value'] }], { smoke: false })).toMatchObject({ ok: true });
  expect(readFileSync(join(foreign, 'sentinel'), 'utf8')).toBe('keep');
  expect(readFileSync(join(dir, 'body/value'), 'utf8')).toBe('dirty');
});

test('cleanup refuses a replacement scratch directory and does not unlock', async () => {
  const { renameSync, rmdirSync } = await import('node:fs');
  const { parent, lock } = fixture();
  const run = beginValidation(parent, { lock, available: enough });
  const moved = join(parent, 'moved');
  renameSync(run.dir, moved); mkdirSync(run.dir);
  expect(() => run.finish()).toThrow('replaced');
  expect(existsSync(lock)).toBe(true); expect(existsSync(run.dir)).toBe(true);
  rmdirSync(run.dir); renameSync(moved, run.dir);
  run.finish();
});
