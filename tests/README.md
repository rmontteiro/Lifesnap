# Test coverage and next acceptance tests

Currently implemented and executed: four shared-contract unit tests and five Firestore/Storage rules tests in the Firebase Emulator Suite. See `implementation-status.md` for exact outcomes.

Still required before broadening the prototype: callable-functions integration tests T11/T12/T19; invitation expiry/revocation/race tests; confirmation idempotency through Functions; deletion cascade/generation-race tests; log sentinel checks; EXIF removal and invalid-image tests; notification/privacy behavior; cache, app-switcher screenshot, and accessibility checks. The remaining T1–T19 acceptance matrix is not fully covered yet.
