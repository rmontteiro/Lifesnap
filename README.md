# LifeSnap prototype scaffold

This is an initial, incomplete development scaffold based on the reviewed technical contracts v0.2. It is restricted to fictitious data and Firebase emulators. The extraction function is a deterministic fake; no external AI provider or production Firebase project is configured.

## Current contents

- `shared`: extraction contract and validation helpers with explicit per-field uncertainty.
- `functions`: callable demo extraction, confirmation, and document listing with server-side family/member authorization.
- `firebase`: default-deny rules for sensitive Firestore paths and all direct Storage access, plus emulator configuration.
- `apps/mobile`: UX handoff; Expo screens remain to be implemented.
- `tests`: six shared unit tests, five emulator rules tests and five transaction-integration tests, plus an explicit checklist of unimplemented acceptance tests.

## Local setup

Requirements: Node.js 22+ and Java 11+. Install locked dependencies with `npm ci`, build using `npm run build`, run shared unit tests with `npm run test:unit`, Firestore/Storage security-rule tests with `npm run test:rules`, and transaction integration tests with `npm run test:functions`. Start local services with `npm run emulators`. Emulator config explicitly points at the `demo-lifesnap` project; never switch this scaffold to a production project.

## Important limits

No production secrets, real documents, paid API calls, or pilot workflows belong in this scaffold. `extractDemo` returns only missing/uncertain fields, so it cannot create a commitment. Confirmation requires real, valid fields to be supplied through a reviewed editing flow before an event can be created. This scaffold is not ready for users or deployment.
