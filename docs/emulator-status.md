# Emulator implementation status — 2026-12-03

This branch begins implementation from the reviewed v0.2 contracts.

## Included
- Default-deny Firestore and Storage rules.
- Backend membership checks for document list/get/image, confirmation, and deletion request.
- Confirmed event creation is transactionally idempotent per document.
- Deletion request marks a document and its event as deleting and increments document generation.

## Deliberate limitations
- No client app or upload implementation is included yet.
- Deletion is only marked; no cleanup worker exists.
- No T1–T19 test run is claimed. The repository branch is not yet executed in an emulator.
- Image retrieval is a callable base64 response prototype, not the final streaming transport.
- Family/member records must be seeded in the emulator for local manual development.

## Next implementation work
1. Replace image callable with authenticated streaming endpoint and test authorization races.
2. Implement generation-checked cleanup worker and retry queue.
3. Add invite issue/revoke/consume endpoints and concurrency tests.
4. Add emulator test harness covering direct rule denial, family isolation, missing/revoked membership, deleting-state hiding, duplicate confirmation, worker races, and log sentinels.
5. Add client state/cache/screenshot protections and verify on iOS/Android.
