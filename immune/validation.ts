import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmdirSync, statfsSync, unlinkSync, writeFileSync, type BigIntStats } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';

// Deliberately independent of the checkout, HOME, and the caller's TMPDIR. Never
// steal a stale lock: after SIGKILL its scratch needs inspection by an operator.
const machineLock = `/tmp/teneral-validation-${process.getuid!()}.lock`;
const minimum = 100_000_000_000n;

/** Unlink files, never chmod them (even plain files may link to the package cache). */
export function removeTree(path: string): void {
  const st = lstatSync(path, { throwIfNoEntry: false });
  if (!st) return;
  if (st.isDirectory()) {
    if ((st.mode & 0o700) !== 0o700) chmodSync(path, st.mode | 0o700);
    for (const name of readdirSync(path)) removeTree(join(path, name));
    rmdirSync(path);
  } else unlinkSync(path);
}

// Linux process identity includes the start tick, so a stale PID is not a lease.
function processInfo(pid: number) {
  const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  return { parent: Number(fields[1]), started: fields[19] };
}

// A check's bun test and its fixture gates run INSIDE its holder's scratch.
// Require both containment and actual process ancestry, not an inherited skip flag.
function nested(lock: string, parent: string): boolean {
  try {
    const { pid, dir, started } = JSON.parse(readFileSync(join(lock, 'owner'), 'utf8'));
    if (typeof dir !== 'string' || !(parent === dir || parent.startsWith(dir + sep))) return false;
    for (let p = process.pid; p > 1;) {
      const info = processInfo(p);
      if (p === pid) return info.started === started;
      p = info.parent;
    }
  } catch { /* incomplete, orphaned, or not our validation */ }
  return false;
}

export function beginValidation(at = tmpdir(), options: { lock?: string; available?: (path: string) => bigint } = {}) {
  const lock = options.lock ?? machineLock;
  const parent = realpathSync(at);
  let owner = true;
  try { mkdirSync(lock, { mode: 0o700 }); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || !nested(lock, parent)) {
      throw new Error(`cannot acquire validation lock ${lock}: ${e}`);
    }
    owner = false;
  }
  let dir: string | undefined;
  let identity: BigIntStats | undefined;
  function verifyIdentity() {
    if (dir) {
      const current = lstatSync(dir, { bigint: true, throwIfNoEntry: false });
      if (current && (!identity || current.dev !== identity.dev || current.ino !== identity.ino)) {
        throw new Error(`validation scratch was replaced: ${dir}; retaining lock`);
      }
    }
  }
  function finish() {
    verifyIdentity();
    if (dir) {
      removeTree(dir);
      if (lstatSync(dir, { throwIfNoEntry: false })) throw new Error(`validation scratch survived: ${dir}`);
      dir = undefined;
    }
    if (owner) {
      const record = join(lock, 'owner');
      if (lstatSync(record, { throwIfNoEntry: false })) unlinkSync(record);
      rmdirSync(lock);
      owner = false;
    }
  }
  try {
    const available = options.available ?? ((path: string) => {
      const s = statfsSync(path, { bigint: true }); return s.bavail * s.bsize;
    });
    const bytes = available(parent);
    if (bytes < minimum) throw new Error(`validation requires ${minimum} available bytes on ${parent}; found ${bytes}`);
    dir = mkdtempSync(join(parent, 'gate-validation-'));
    identity = lstatSync(dir, { bigint: true });
    if (owner) writeFileSync(join(lock, 'owner'), JSON.stringify({ pid: process.pid, started: processInfo(process.pid).started, dir }), { flag: 'wx' });
    return { dir, verifyIdentity, finish };
  } catch (e) { finish(); throw e; }
}
