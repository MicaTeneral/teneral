// Run only under reap-fixture.pl, not in the suite's process tree at large.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { makeLineage, writeFiles, commitAll } from '../helpers';

function stat(pid: number) {
  try {
    const line = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = line.slice(line.lastIndexOf(')') + 2).split(' ');
    return { state: fields[0], start: fields[19] };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

class StillPresent extends Error {}
async function mustDisappear(pid: number, start: string) {
  const end = performance.now() + 10_000;
  for (;;) {
    const current = stat(pid);
    if (!current) return; // A zombie (or even a reused PID) is not absence.
    if (performance.now() >= end) throw new StillPresent(`pid=${pid} initialStart=${start} state=${current.state} start=${current.start}`);
    await Bun.sleep(50);
  }
}

async function control() {
  const child = Bun.spawn(['sleep', '300']);
  try {
    const start = stat(child.pid)!.start;
    try { await mustDisappear(child.pid, start); }
    catch (e) {
      const live = stat(child.pid);
      if (!(e instanceof StillPresent) || live?.start !== start || live.state === 'Z' || child.exitCode !== null) throw e;
      console.error(`expected timeout: ${e.message}`);
      // Only teardown, below, may stop this child.
      return;
    }
    throw new Error('accepted a live child');
  } finally { child.kill(); await child.exited; }
}

async function gate() {
  const { dir, seed } = makeLineage({ 'body/a.ts': 'export const a = 1;\n' });
  writeFiles(dir, { 'body/a.ts': 'export const a = 2;\n' });
  const next = commitAll(dir, 'next');
  const pidFile = join(dir, '.teneral', 'check.pid');
  const modulePath = (name: string) => JSON.stringify(resolve(import.meta.dir, '../../immune', name));
  // Delegate admission unchanged, but give this doomed runner a lock under its own scratch.
  const script = `import { mock } from 'bun:test';
  import { beginValidation } from ${modulePath('validation.ts')};
  const admit = beginValidation;
  mock.module(${modulePath('validation.ts')}, () => ({beginValidation: at => admit(at, {lock: ${JSON.stringify(join(dir, '.teneral', 'private.lock'))}})}));
  const { runGates } = await import(${modulePath('gates.ts')});
  const result = await runGates(${JSON.stringify(dir)}, ${JSON.stringify(seed)}, ${JSON.stringify(next)}, [{gate: 'stays', cmd: ['bash','-c','echo $$ > "$1"; sleep 300','check',${JSON.stringify(pidFile)}]}]);
  throw new Error(JSON.stringify(result));`;
  const runner = Bun.spawn([process.execPath, '-e', script], { stderr: 'inherit' });
  let pid: number | undefined, start: string | undefined;
  try {
    const end = performance.now() + 30_000;
    while (!(existsSync(pidFile) && (pid = Number(readFileSync(pidFile, 'utf8'))))) {
      if (runner.exitCode !== null || performance.now() >= end) throw new Error('check did not announce itself');
      await Bun.sleep(50);
    }
    start = stat(pid)!.start;
    runner.kill('SIGKILL');
    await runner.exited;
    if (runner.signalCode !== 'SIGKILL') throw new Error(`unexpected runner exit: ${runner.signalCode}`);
    await mustDisappear(pid, start);
  } finally {
    if (runner.exitCode === null && !runner.signalCode) runner.kill('SIGKILL');
    await runner.exited;
    if (pid && start && stat(pid)?.start === start) process.kill(-pid, 'SIGKILL');
  }
}

await (process.argv[2] === 'control' ? control() : gate());
