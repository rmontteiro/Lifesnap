# Implementation status — scaffold v0.4

**Date:** 2026-12-03  
**Status:** Local emulator scaffold; incomplete; no production deployment.

## Claude review v0.2 changes

- Confirmation requires an explicit `assigneeUid`; the transaction verifies that the selected member is active and belongs to the same family. The event stores that validated UID. `listDemoMembers` returns only active members for the authorized family.
- Generation/state conflicts now return callable code `aborted` and an actionable reload/retry message.
- Deletion first marks the source and event as `deleting` and increments the generation in a transaction. A Firestore update handler then removes all Storage objects under the document-owned prefix, plus the event and source document trees. The cleanup is idempotent and requests retries on transient failures.
- Tests now cover actual callable handlers with synthetic auth contexts, active/revoked/missing membership, cross-family assignment attempts, non-uploader deletion denial, and Firestore/Storage cleanup. Rules tests assert expected member UIDs instead of a fragile count.

## Validation performed

- `npm run build`: passed.
- `npm run test:unit`: 6 passed, 0 failed.
- `npm run test:rules`: 5 passed, 0 failed.
- `npm run test:functions`: 10 passed, 0 failed.
- Total: 21 passing tests, 0 failures.

The test suite records two environment constraints. First, the Functions emulator loads definitions but cannot start its runtime in this environment (`listen EPERM` on its Unix socket). The test script therefore invokes the actual callable handler `.run()` methods with synthetic authenticated request contexts, and invokes the cleanup-trigger handler directly with Firestore emulator snapshots. This verifies handler logic and the cleanup operations but does not verify Firebase Auth JWT/HTTP transport, Eventarc delivery, or automatic retry behavior. Second, the host runtime is Node.js 24 while Functions target Node.js 22.

## Not implemented or not verified

- Expo capture/review/calendar/family/privacy screens and upload flow.
- Production-ready deletion guarantees across client caches and any future data stores. The tested cascade removes Storage objects under the owned prefix and Firestore source/event trees, but trigger delivery/retry has not been tested end-to-end. Do not publish a user-facing deletion promise yet.
- Image validation/EXIF removal, invitations, notifications, client cache/screenshot controls, export/correction, and log-sentinel privacy tests.
- Firebase Auth token verification and callable HTTP transport tests; full acceptance suite T1–T19.
- Node 22 runtime parity.
- Provider/terms/retention decisions for AI and legal/privacy decisions concerning minors or health data remain with Robson. No token, production project, real document, paid API or pilot was used.

## Design notes

The demo extraction deliberately leaves title/date missing, so it cannot create events. Event tests use synthetic valid extraction and an explicitly selected active test member. Deleted source documents/events and test objects are removed from emulator storage; no real data was present.
