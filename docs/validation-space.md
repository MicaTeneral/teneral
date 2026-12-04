Full gates and manual test discovery require 20,000,000,000 available bytes on
their scratch filesystem before starting. Set `TENERAL_VALIDATION_MIN_BYTES`
to a positive decimal byte count (digits only, no leading zero) to override.
A single serial run sampled 8,071,720,960 scratch bytes; the default allows
headroom, not a worst-case guarantee. The check neither reserves space nor
locks out other processes. The default gate runner admits its checkout before
setup; its two test processes use that admission rather than rechecking after
setup has consumed space. An offer also checks before making its outer checkout.

On Linux, with readable `/proc/self/cmdline`, one existing test file named by
`./` or absolute path (e.g. `bun test ./test/immune/validation-space.test.ts`)
can run on less space. `bun test test/immune/validation-space.test.ts` is **not**
an exact path: Bun uses that argument as a substring filter during discovery.
