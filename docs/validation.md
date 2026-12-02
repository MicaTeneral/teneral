# Local validation admission (Linux)

Gate runs, offer seed checks and full test discovery with this checkout's `bunfig.toml`
share `/tmp/teneral-validation-<uid>.lock`. Contention fails before launch;
retry after the holder finishes. This coordinates cooperating checkouts of the
same user with the same `/tmp`, not separate container mount namespaces.

Set `TENERAL_VALIDATION_MIN_BYTES` to a positive decimal byte count to override the default 20 GB reserve. One serial run sampled 8.07 GB of scratch for 1,931 tests; the rest allows for dependencies, missed peaks and run-to-run variation. This is not a worst-case bound.

Admission checks `bavail * bsize >= configured minimum` on the filesystem of the
scratch parent (`.teneral` for gates, the effective temp directory for manual
tests). This is a preflight, not a reservation. Nested fixture runs inside the
holder's scratch use the outer lease after checking process ancestry. They
still check space and remove their own scratch. Read-only gate decisions that
launch nothing do not need a lease.

On uncatchable death (or a cleanup fault), a lock may remain. Do not retry by
removing a live lock or sweeping `gate-*` directories. Inspect the lock's
`owner` record (PID, Linux start tick, exact scratch directory), verify the
holder and checks have stopped, and reconcile only that scratch and its exact
git worktree registration before releasing the stale lock. A missing record
can mean a process died during admission; it is not evidence that a lock is
safe to break. Existing older checkouts without this guard do not participate.
A single explicitly named test file may run on smaller scratch and still cleans
its own directory. Directory scans are not treated as focused tests.

Small offline checks: `bun test test/immune/validation.test.ts` and, outside
any running test, `bash test/immune/manual-validation.sh`.
