#!/usr/bin/env bash
# Run directly, outside bun test: exercise the real preload as the outer holder.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
fixture=$(mktemp -d); holder=
cleanup() {
  if [[ -n "$holder" ]]; then kill -TERM "$holder" 2>/dev/null || :; wait "$holder" || :; fi
  rm -rf -- "$fixture"
}
trap cleanup EXIT
for checkout in first second; do
  mkdir -p "$fixture/$checkout"/{immune,test} "$fixture/tmp-$checkout"
  cp "$root/bunfig.toml" "$fixture/$checkout/"
  cp "$root/test/tmp.ts" "$fixture/$checkout/test/"
  cp "$root/immune/validation.ts" "$fixture/$checkout/immune/"
done
cat > "$fixture/first/holder.test.ts" <<'TS'
import { test } from 'bun:test';
import { writeFileSync } from 'node:fs';
test('hold', async () => {
  writeFileSync('../ready', process.env.TMPDIR!);
  await Bun.sleep(20000);
}, 30000);
TS
cat > "$fixture/second/rival.test.ts" <<'TS'
import { test } from 'bun:test';
import { writeFileSync } from 'node:fs';
writeFileSync('../launched', process.env.TMPDIR!);
test('small', () => {});
TS
(cd "$fixture/first"; TMPDIR="$fixture/tmp-first" exec bun test) >"$fixture/holder.log" 2>&1 & holder=$!
for ((i=0;i<500;i++)); do [[ ! -s "$fixture/ready" ]] || break; sleep .01; done
[[ -s "$fixture/ready" ]] || { cat "$fixture/holder.log"; exit 1; }
rival() { (cd "$fixture/second"; TMPDIR="$fixture/tmp-second" bun test); }
if rival >"$fixture/rival.log" 2>&1; then echo 'rival unexpectedly admitted'; exit 1; fi
grep -q 'cannot acquire validation lock' "$fixture/rival.log"
[[ ! -e "$fixture/launched" ]]
kill -TERM "$holder"; status=0; wait "$holder" || status=$?; holder=
[[ $status = 143 && ! -e "$(cat "$fixture/ready")" ]]
rival
[[ -s "$fixture/launched" && ! -e "$(cat "$fixture/launched")" ]]
unset TENERAL_VALIDATION_MIN_BYTES
# The Linux shared-memory filesystem is naturally small; do not fill any disk.
if [[ -d /dev/shm && $(df -B1 --output=avail /dev/shm | tail -1) -lt 20000000000 ]]; then
  small=$(mktemp -d /dev/shm/teneral-test.XXXXXXXX)
  rm "$fixture/launched"
  (cd "$fixture/second"; TMPDIR="$small" bun test ./rival.test.ts -t small)
  [[ -s "$fixture/launched" && ! -e "$(cat "$fixture/launched")" ]]; rm "$fixture/launched"
  if (cd "$fixture/second"; TMPDIR="$small" bun test) >"$fixture/small.log" 2>&1; then exit 1; fi
  grep -q 'requires 20000000000 available bytes' "$fixture/small.log"
  [[ ! -e "$fixture/launched" ]]; rmdir "$small"
fi
# Keep a real outer lease across a failing child and a subsequent successful one.
cat > "$fixture/second/parent.ts" <<'TS'
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { beginValidation } from './immune/validation';
process.env.TENERAL_VALIDATION_MIN_BYTES = "21000000000";
const outer = beginValidation();
delete process.env.TENERAL_VALIDATION_MIN_BYTES;
try {
  assert.throws(() => beginValidation(outer.dir, { available: () => 20500000000n }), /requires 21000000000/);
} catch (error) { outer.finish(); throw error; }
try {
  for (const fail of ['yes', 'no']) {
    const child = Bun.spawnSync([process.execPath, 'test'], { env: { ...process.env, TMPDIR: outer.dir, FIXTURE_FAIL: fail }, stdout:'pipe', stderr:'pipe' });
    assert.equal(child.exitCode, fail === 'yes' ? 1 : 0, child.stderr.toString());
    const scratch = readFileSync('../launched','utf8');
    assert.equal(scratch.startsWith(outer.dir + '/'), true);
    assert.equal(existsSync(scratch), false);
    assert.equal(existsSync(outer.dir), true);
  }
} finally { outer.finish(); }
assert.equal(existsSync(outer.dir), false);
TS
cat >> "$fixture/second/rival.test.ts" <<'TS'
test('injected failure', () => { if (process.env.FIXTURE_FAIL === 'yes') throw Error('expected failure'); });
TS
(cd "$fixture/second"; TMPDIR="$fixture/tmp-second" bun parent.ts)
