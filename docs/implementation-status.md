# Implementation status — initial scaffold

**Date:** 2026-12-03  
**Status:** Initial backend/security scaffold; incomplete; no production deployment.

## Implemented

- Shared TypeScript extraction schema (`schemaVersion: 1`) with explicit `low`, `high`, and `missing` states and runtime shape validation.
- Callable Functions for fake extraction, confirmation and document listing; each validates authenticated UID, active family, active membership, role, identifiers and resource state.
- The fake extractor makes no external requests and leaves all user-entered values missing; therefore it cannot create an event.
- Event IDs use the source document ID; confirmation is transactional and idempotent.
- Firestore direct access to documents, events, invites and undeclared paths is denied. Direct Storage access is denied. Family/member reads are limited to active members.
- Emulator config explicitly targets `demo-lifesnap` and uses Node.js 22 runtime configuration.

## Validation actually performed

- `npm run build`: passed (shared and Functions TypeScript compilation).
- `npm run test:unit`: passed, 4 tests.
- `npm run test:rules`: passed, 5 tests on Firestore and Storage Emulators, including cross-family, revoked/missing member, inactive family, direct sensitive-record get/list, default-deny paths, filtered active-member listing and a Storage upload denial.
- `npx firebase emulators:exec --project demo-lifesnap --only auth,functions,firestore,storage "node -e 'process.exit(0)'"`: passed; all three Functions loaded. This was a startup smoke check, not a Functions authorization test.
- The local host runs Node.js 24; Functions are configured for supported Node.js 22 and emulator logs note the host/runtime mismatch. Validate again under Node 22 before relying on runtime parity.

## Not implemented / not verified

- Expo capture/review/calendar/family/privacy screens and image upload flow.
- Invitation lifecycle; deletion worker and generation-based cascade; image validation, recoding and EXIF removal; notifications; local cache/screenshot controls; data export/correction.
- End-to-end callable Function tests, and full acceptance tests T1–T19 are not yet complete. The rules test suite initially caught an unfiltered list of revoked member records; the rule and test now require an active-status filter, and the final run passes.
- No production Firebase project, external AI provider, secrets, real documents, paid API, pilot, or user-facing privacy promise.

## Known limitations

- `confirmDemo` is a scaffold endpoint. Since `extractDemo` deliberately leaves required values missing, confirmation returns a validation failure until a future reviewed edit flow supplies valid values.
- Family-member records should contain only minimal display fields; do not store contact or authentication data there. The UI/backend should expose only display name and role.
- Client protections against cache, screenshots and OS app-switcher previews remain unimplemented.
- Test the missing-member authorization path, function-level T11/T12/T19 cases, deletion/read races, and bytes already delivered to a client.
