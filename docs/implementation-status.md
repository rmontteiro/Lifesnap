# Implementation status — LifeSnap scaffold v0.5

**Date:** 2026-12-03  
**State:** local emulator scaffold; incomplete; no deployment.

## Changes since v0.4

- Confirmation requires an explicit assignee UID. Inside the transaction, the server checks the selected member path belongs to the same family and that the member is active with an allowed role. The confirmed event stores that UID.
- State/generation conflicts return callable code `aborted` with a reload/retry message.
- Deletion atomically marks the document/event deleting and creates a durable cleanup job with a generation. The document remains listable with `cleanupStatus` while deletion is running.
- A Firestore creation trigger performs idempotent Storage-prefix and Firestore-tree cleanup. A scheduled sweep reclaims queued/retrying jobs and expired processing leases. Failures store sanitized error code, attempts and next attempt time; the document stays `retrying` until successful cleanup.
- Integration tests exercise actual callable wrappers for all five callables against anonymous, revoked, missing and cross-family identities. Trigger E2E and failure/retry paths are covered.

## Validation

Final run under Node 22.23.5: build passed; unit tests 6/6; Firestore/Storage rules 5/5; Functions integration 12/12; total 23 passed, 0 failed. Raw command output is provided separately in the v0.5 Drive package.

The stock Functions emulator could not open its Unix IPC socket in this sandbox (`listen EPERM`), causing the trigger test to time out. To run the actual emulator trigger, only the installed Firebase CLI under local `node_modules` was adapted to use TCP for the runtime transport. This environmental shim is not included in project source or the package. Under this adaptation the test observed the Firestore trigger execute and complete, then all 12 integration tests passed. Re-run the default CLI flow in an unrestricted environment.

Callable handlers are invoked via `.run()` with synthetic auth context; Firebase Auth token verification and real callable HTTP transport are not covered. Rules have their own emulator tests.

## Not implemented or not verified

- Expo client, upload flow, review/calendar/family/privacy screens.
- Full deletion guarantees for client caches, backups, future data stores, logs, EXIF, or records outside the known document prefix/event tree. Do not publish a product privacy promise yet.
- JWT/HTTP auth integration, open-screen revocation, log-sentinel privacy tests, EXIF/upload validation, invitations, complete family deletion, and full acceptance suite T1–T19.
- Production indexes/capacity for scheduled retry scanning (bounded at 100 tasks per pass).
- Provider/terms/retention decisions for AI, and legal/privacy decisions concerning minors or health data remain open with Robson. No real AI provider, paid service, real data, production project, or token was used.
