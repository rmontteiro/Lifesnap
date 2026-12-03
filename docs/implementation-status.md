# Implementation status — scaffold v0.3

**Date:** 2026-12-03  
**Status:** Local emulator scaffold; incomplete; no production deployment.

## Corrections in v0.3

- Confirmation now requires `reviewedUncertainFields` to match exactly the fields marked `high`: unknown names, duplicates, missing entries and extras are rejected.
- Confirmed events copy validated values from the stored extraction: category, title, due date, family timezone, amount, currency, assignee hint and action. `assigneeUid` remains null until a future explicit member-selection flow validates it.
- Extraction, confirmation and deletion mutations run in Firestore transactions that recheck active family/member, document state and the expected generation. Deletion increments generation and marks any derived event `deleting` in the same transaction.
- Added a demo deletion marker endpoint; it starts deletion but does not implement the asynchronous cascade cleanup.
- Family/member authorization failures use a generic `Access denied.` response.

## Validation actually performed

- `npm run build`: passed; shared package and Functions TypeScript compilation.
- `npm run test:unit`: passed, 6 tests for extraction validation, exact uncertainty review and event mapping.
- `npm run test:rules`: passed, 5 tests on Firestore and Storage emulators.
- `npm run test:functions`: passed, 5 Firestore emulator integration tests for rejected review entries, event content, stale generations, and deletion races with extraction and confirmation.
- Final totals: 16 tests passed across the three suites; 0 failed.

The first Functions integration attempt failed because the test harness and Functions workspace loaded different Firebase Admin/Firestore versions, so Transaction rejected the test references. The workspace now resolves the same Firebase Admin version in both places; after that fix the full Functions emulator suite passed.

## Not implemented / not verified

- Expo capture/review/calendar/family/privacy screens and image upload flow.
- Asynchronous deletion cascade, image validation/EXIF removal, invitations, notifications, client cache/screenshot controls, data export/correction.
- Callable HTTP/auth end-to-end tests. The integration suite exercises the same Firestore transaction helpers used by the callable handlers; it does not validate Firebase Auth token handling or the callable HTTP wrapper.
- Full acceptance suite T1–T19 is not complete.
- No production Firebase project, external AI provider, secrets, real documents, paid API, pilot, or user-facing privacy promise.

## Remaining runtime and product limitations

- The workspace host runs Node.js 24 while Functions target Node.js 22; emulator logs note use of the host runtime. Revalidate under Node 22 before relying on runtime parity.
- Demo extraction deliberately leaves title/date missing, so it cannot produce a confirmed event. The transaction event mapping is covered using synthetic valid extraction fixtures.
- Deletion marks the source and any existing event as deleting with an incremented generation; actual cleanup of images, extracted data and derived records is not implemented.
- The client and user-facing privacy safeguards remain unimplemented.
