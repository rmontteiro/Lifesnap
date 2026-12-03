# LifeSnap prototype scaffold

Incomplete local-development scaffold based on the reviewed technical contracts v0.2 and Claude scaffold review v0.2. It uses fictitious data and Firebase emulators only. Extraction is deterministic and fake; no external AI provider or production Firebase project is configured.

## Current contents

- `shared`: typed extraction contract, uncertainty validation and event construction.
- `functions`: callable demo handlers with family/member authorization, explicit active-member assignment, generation-conflict responses, and an idempotent Firestore/Storage deletion-cleanup worker.
- `firebase`: default-deny client rules for sensitive Firestore paths and Storage.
- `apps/mobile`: UX handoff; Expo screens remain to be implemented.
- `tests`: contract, rules, callable-handler authorization, transaction-race and deletion-cascade tests. See `docs/validation-report.md` for the exact scope and limitations.

## Local setup

Requirements: Node.js 22+ and Java 11+. Install dependencies with `npm ci`, build using `npm run build`, run shared unit tests with `npm run test:unit`, rules tests with `npm run test:rules`, and Functions/Firestore/Storage integration tests with `npm run test:functions`. Start local services with `npm run emulators`. The configured project is `demo-lifesnap`; do not switch this scaffold to a production project.

## Important limits

No production secrets, real documents, paid API calls, or pilot workflows belong in this scaffold. `extractDemo` returns missing/uncertain fields and cannot create a commitment. Confirmation requires valid reviewed fields plus an explicit assignee selected from active family members. This scaffold is not ready for users or deployment. The privacy statement remains draft until deletion-trigger delivery/retries, client cache handling and the remaining acceptance tests are independently validated.
