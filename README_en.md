# 🌿 LifeSnap - English Version

**"AI suggests, humans decide."**

🌐 **Other languages:** [Português](README.md) · [Español](README_es.md)

Household management app that turns photos of physical documents (bills, medical prescriptions, school notices) into confirmed actions, shared family calendars, and morning summaries. Available as a web MVP (HTML) and a native Android app (React Native).

**Version:** 0.6 (Android) · 0.5 (Web MVP)
**Status:** Technical Validation Complete · Android app in development · Awaiting Legal Validation for Pilot
**Repository:** https://github.com/rmontteiro/Lifesnap

---

## 🎯 UX Principles

| Principle | Description |
|---|---|
| **Human Sovereignty (RF03)** | Nothing becomes a commitment without human confirmation. AI never invents data. |
| **Uncertainty Transparency (RF02)** | Fields with `high` or `missing` uncertainty are highlighted with a yellow badge. |
| **Efficiency** | From photo to confirmation in no more than 4 taps. |
| **Rigorous Accessibility** | High contrast, scalable text, targets ≥ 44pt. |
| **Welcoming Language** | No financial or technical jargon. |

---

## 📁 Repository Structure

```
lifesnap/
├── index.html                  # Web MVP (single-file, all screens)
├── apps/
│   ├── mobile/                 # Android emulator setup scripts (Ubuntu)
│   └── LifeSnapMobile/         # Native Android app (React Native 0.89 + TypeScript)
├── functions/                  # Cloud Functions (backend API + AI)
├── shared/                     # Shared domain logic (@lifesnap/shared package)
├── firebase/                   # Firebase configuration (Auth, Firestore, Storage)
└── tests/                      # Security rules & integration tests
```

---

## 🛠️ How to Run

### Option A — Web MVP in the Browser
```bash
python3 -m http.server 8080
# Open: http://localhost:8080
```

### Option B — Android Emulator (to test the Web MVP)
```bash
cd apps/mobile
chmod +x setup-android-emulator-ubuntu.sh
./setup-android-emulator-ubuntu.sh
source ~/.bashrc
python3 -m http.server 8080
emulator -avd LifeSnap_Pixel
# In the emulator: http://10.0.2.2:8080
```

### Option C — Native Android App (LifeSnapMobile)
```bash
cd apps/LifeSnapMobile
npm install
npm start              # Metro bundler
npm run android        # Build + install on emulator/device
```
- **Minimum SDK:** Android API 24 (Android 7.0) · **Compile/Target:** API 37
- Emulator: use `http://10.0.2.2:<port>` to reach local APIs on your laptop
- Tests: `npx jest`

---

## ✅ Implemented Features

### 3 Input Methods (Web + Android)
1. **📷 Photo** — Camera or gallery
2. **🎙️ Audio** — Live recording or file upload
3. **⌨️ Typing** — Complete manual form
4. **📄 Document upload** — Import existing files

### Main Screens (Android app — `apps/LifeSnapMobile`)
1. **Home / Capture** — Photo hero + methods grid
2. **Review** — "I found this. Does it look right?" with uncertainty badges
3. **Morning Summary** — "Your day in family"
4. **Agenda** — Calendar view with adjustable time lapse
5. **Family** — Members + invite via high-entropy link
6. **Backup (Google Drive)** — Connect Google account and sync

### 🗓️ Agenda with Adjustable Time Lapse (Android)
- Views: **Day · Week · Two weeks · Month**, with cursor navigation (previous/next/today)
- Pure, testable logic in `src/agenda/agendaLogic.ts` (covered by unit tests)
- **Complete aggregation**: confirmed local documents **and** events imported from Google Calendar show up together in the grid, with no losses across lapses
- ⚠️ *Roadmap:* the visual `AgendaScreen` is not yet registered in the app navigator; the aggregation logic is already integrated into the API and tests

### 🔒 Google Calendar Integration (Android)
- OAuth 2.0 with PKCE (`src/drive/googleAuth.ts`)
- Two-way sync of confirmed commitments
- Imported external events displayed in the agenda with origin marked (`source: 'gcal'`)

### ☁️ Google Drive as Document Repository (Android)
Once the Google account is connected, the app automatically creates and manages the **`Lifesnap_db`** folder at the Drive root:
```
Lifesnap_db/
└── 2026/
    ├── 01/   ← one JSON document per key-value entry
    ├── 02/
    └── ...
```
- **Key-value:** each document is stored as a file in Drive; a local **SQLite** database (`src/drive/sqliteIndex.ts`) indexes `key → fileId/path`, enabling offline index reads and full index rebuild from Drive
- Implementation in `src/drive/` (`driveStore.ts`, `pathUtils.ts`, `sqliteIndex.ts`) with tests in `__tests__/driveStore.test.ts`

---

## 🧪 Technical Validation

| Domain | Result |
|---|---|
| TypeScript build (web + mobile) | ✅ Approved |
| Unit (Shared) | ✅ 6/6 |
| Unit (Android — RN) | ✅ 11/11 (3 suites: App, reviewLogic, driveStore) |
| Rules (Security) | ✅ 5/5 |
| Integration (Functions) | ✅ 12/12 |

---

## 🚧 Pilot Blockers

- 🔴 **B3** — AI provider and data sovereignty
- 🔴 **B4** — Minors' and health data (LGPD/GDPR)

> No privacy promise will be published and no invite will be sent without formal human approval of B3 and B4.

---

## 📊 Pilot Strategy

- 50 families · 30 days · US$ 5.99/month
- Week 1 goal: 60% active · Day 30 goal: 40% active
- Infrastructure cap: US$ 50.00 in the first month

---

Copyright © 2026 LifeSnap. All rights reserved.

---
