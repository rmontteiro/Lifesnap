# LifeSnap emulator foundation

This branch contains a first backend/security baseline for local emulator work. It is not production-ready. Use synthetic fixtures only; no real family documents, provider credentials, or production Firebase project.

## Requirements
- Node.js 20
- Firebase CLI (install globally or run through npx)
- Java runtime for the Firestore emulator

## Start
1. `cd functions && npm install && npm run build`
2. From the repository root, run `npx firebase-tools emulators:start --only auth,functions,firestore,storage`
3. Configure the Firebase client to use the local emulator endpoints before running a client.

## Current scope
- Firestore and Storage deny direct access to documents, events, invites, and object bytes.
- Callable functions require Firebase Authentication and re-check active family and member status.
- Document listing/get/image access is backend-mediated; deleting documents are hidden.
- Confirmation creates an event idempotently by document ID.
- Deletion marks the document and derived event as deleting and increments a generation.

## Not yet implemented
Upload pipeline and validation, durable deletion worker and retries, family deletion, invite lifecycle, event list/update endpoints, client screens, privacy UI controls, offline/cache/screenshot protections, rate limiting, pagination cursor, and the complete T1–T19 emulator suite. The image endpoint currently returns base64 via callable response and should be replaced with a streaming HTTP endpoint before pilot.

Do not treat this baseline as passing security review or acceptance tests. B3 (AI provider) and B4 (minors/health data) remain human/legal decisions.
