# Test coverage and next acceptance tests

Executed in the current scaffold: six shared-contract unit tests, five Firestore/Storage security-rule tests and five Firestore emulator transaction-integration tests. See `docs/validation-report.md` for commands, observed names and outcomes.

The transaction integration tests call the same service helpers used by Functions, but do not exercise Firebase Auth token verification or the callable HTTP wrapper. Remaining work includes callable auth tests for two families/revoked membership; invitation lifecycle; asynchronous deletion cleanup; image validation and EXIF removal; log sentinel tests; notifications and cache/screenshot behavior; and accessibility. Full T1–T19 coverage is not complete.
