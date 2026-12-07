# Release 0.3b scope: Offline-capable POS Queue, Signed Catalog Cache & Idempotent Replay

Status: IMPLEMENTED on the local demo store and Firestore emulator (`demo-rdv-enterprise`).

Sources: `docs/MASTER_ARCHITECTURE.md` (POS offline rules), `docs/DEVELOPMENT_ROADMAP.md` (0.3), `docs/ACCEPTANCE_TESTS.md` (POS/BOM gate), `docs/RELEASE_0.3_SCOPE.md`.

All offline catalogs, local receipts, and sync journals in this release are SAMPLE / local development data (`taxStatus: 'not configured'`, cash-only). Browser `localStorage` is used for the local development kit queue rather than encrypted native SQLite (production requires encrypted SQLite / local hub hardware and backup power).

## 1. Goal

Complete the Release 0.3b offline resilience gap from `docs/RELEASE_0.3_SCOPE.md` so a branch terminal can cache a signed catalog snapshot, process cash sales during connectivity loss with local receipt numbering, local KDS tickets, and explicit unsynced indicators, and reconcile idempotently once online without losing paid receipts or double-deducting stock.

## 2. In scope (implemented)

- **Snapshot Signing & Deterministic Sorting (`src/offline.mjs`):**
  - `computeSnapshotDigest(payload)` computes a canonical SHA-256 hex digest across branch items, published prices, published recipes (BOMs), and branch active terminals.
  - `signCatalogSnapshot(payload)` attaches `catalogDigest` + HMAC-SHA256 `signature`; `verifyCatalogSnapshot(snapshot)` verifies signature (`timingSafeEqual`) and expiry before sync.
  - `sortOfflineEvents(events)` orders queued events deterministically by `clientCapturedAt` ascending, tie-breaking by `saleId`.
- **Signed Snapshot & Idempotent Sync Endpoints (`src/catalog.mjs`):**
  - `GET /api/pos/offline-snapshot?branchId=...`: Branch-scoped signed snapshot download (`403` + `access.denied` on cross-branch or unauthorized roles).
  - `POST /api/pos/offline-sync`: Verifies snapshot HMAC (rejects tampered snapshots `400`), prohibits offline loyalty QR/reward redemptions (`400`), sorts out-of-order batches chronologically, and replays each sale idempotently inside atomic `store.commit(...)` transactions:
    - Authoritative server BOMs/prices compute stock deductions, balanced cash/sales journals, and KDS tickets once per deterministic `saleId` (`replayedCount` on duplicate batch replay).
    - Never silently rejects paid offline sales: records `short-stock`, `offline-price-variance`, `offline-closed-day` (posts onto open current day when prior date closed), and `offline-closed-day-hold` (holds receipt in `exceptions` when posting day is locked) for investigation.
- **Browser Offline Queue & Local KDS (`public/app.js`):**
  - Branch-scoped `localStorage` cache for signed catalog snapshot, queued offline sales, and `OFFLINE LOCAL` KDS tickets.
  - Offline Resilience bar (`Cache Signed Catalog`, `Go Offline Mode` / `Switch Online`, `Sync Queued Sales`), explicit `OFFLINE / UNSYNCED QUEUE ACTIVE` banner, `UNSYNCED · OFFLINE LOCAL RECEIPT` tagging, automatic fallback when `api('sales', ...)` hits a network `TypeError`, and disabled offline loyalty lookup/redemption.
- **Verification (`tests/pos-offline.test.mjs`):**
  - 6 automated tests (`O0`–`O5`) covering HMAC tamper detection, out-of-order replay, **10 Hot Americanos** offline sync & idempotent batch replay, short-stock/price-variance/closed-day controlled exceptions, offline loyalty prohibition, browser walkthrough, and Firebase Auth/Firestore emulator parity.
