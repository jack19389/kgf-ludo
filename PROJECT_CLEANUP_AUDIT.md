# Project Cleanup & Safe File Optimization Audit

**Project:** LUDOX Platform (KGF Ludo)  
**Date & Time:** October 17, 2026  
**Auditor:** Senior Software Engineer & Repository Auditor (Antigravity IDE)  
**Baseline Git Checkpoint:** Commit `36a49bf` on branch `cleanup/safe-optimization`

---

## 1. Project Architecture & Ecosystem Overview

- **Language & Runtime:** TypeScript 5.x / JavaScript (Node.js)
- **Framework:** Next.js 16.3.5 (App Router with dynamic server API routes and client UI)
- **UI & Styling:** React 18, Tailwind CSS 3.4.1, Framer Motion, Vanilla CSS Design System Tokens
- **Database & Backend Services:** 
  - Google Cloud Firestore (multi-collection transactional database)
  - Firebase Authentication & Firebase Admin SDK
  - Cloudinary via `next-cloudinary` (Image & QR Screenshot uploads)
  - RapidAPI Ludo Matchmaking Provider
  - PhonePe Payment Gateway Integration (Webhooks & Order Management)
- **Package Manager:** npm (with `package-lock.json`)

---

## 2. Protected Files Matrix (Phase 2 Compliance)

The following files are strictly preserved and safeguarded from modification or deletion:

| Category | Protected Files / Directories | Reason |
| :--- | :--- | :--- |
| **Secrets & Credentials** | `.env.local`, `.env.example` | Contains sensitive API keys, Firebase service account keys, and gateway credentials. |
| **Firebase Security Rules** | `firestore.rules`, `storage.rules`, `firestore.indexes.json` | Production authorization, data integrity, and index performance. |
| **Core App & Entry Points** | `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css` | Root providers, maintenance guards, application entry point. |
| **Authentication & Profile** | `src/providers/AuthProvider.tsx`, `src/lib/auth/server.ts`, `src/app/api/auth/*` | End-to-end user session verification and role-based access control. |
| **Financial & Payments** | `src/app/wallet/*`, `src/app/api/payments/*`, `src/lib/payments/phonepe.ts`, `src/lib/models/wallet.ts` | Coins balance, QR transactions, UPI settlement, and ledger records. |
| **Admin & Match Engine** | `src/app/admin/*`, `src/app/api/admin/*`, `src/lib/ludo/provider.ts` | Dispute settlement, game matchmaking, system audit logs, and analytics. |
| **Core Utilities** | `src/lib/rate-limit.ts`, `src/lib/utils/fee.ts`, `src/providers/SettingsProvider.tsx` | Platform fee structure, DDoS/brute-force rate limiting, and real-time settings. |

---

## 3. Detailed Audit Table (Phase 1)

| Path / Item | Category | Why It Appears Unnecessary | Supporting Evidence | Risk Level | Recommended Action |
| :--- | :--- | :--- | :--- | :---: | :---: |
| `tsconfig.tsbuildinfo` | Build Artifact | TypeScript incremental build cache accidentally committed to repository root. | Already explicitly ignored in `.gitignore` (`*.tsbuildinfo` line 39). Regenerates automatically during build. | **LOW** | **SAFE TO REMOVE** (Untrack & delete from repo) |
| `test-db.js` | Scratch Script | One-time scratch script used during early database setup to insert `tier-TEST`. | Not referenced in `package.json` scripts, build steps, or runtime modules. Inserts test data (`tier-TEST`). | **LOW** | **SAFE TO REMOVE** |
| `clsx` (Dependency) | Package Dependency | Installed in `package.json` but never imported anywhere in the codebase. | Ripgrep search for `from 'clsx'` and `clsx(` yielded 0 matches across `src/`. | **LOW** | **SAFE TO REMOVE** |
| `tailwind-merge` (Dependency) | Package Dependency | Installed in `package.json` but never imported anywhere in the codebase. | Ripgrep search for `from 'tailwind-merge'` yielded 0 matches across `src/`. | **LOW** | **SAFE TO REMOVE** |
| `extract-indexes.js` | One-off Debug Script | Debugging script previously used to trigger Firestore queries and print index links. | Not linked to `package.json` scripts or application code. Contains utility queries for indexing. | **MEDIUM** | **REVIEW** (Keep in `scripts/` or retain in root as admin reference) |
| `setup-admin.js` | Utility Script | Standalone Node.js script used to seed or reset the master admin user account. | Not executed during build or runtime, but provides high utility for manual admin seeding. | **HIGH** | **KEEP** (Valuable operational maintenance tool) |
| `cloudinary` (Dependency) | Package Dependency | Direct Node.js backend SDK (`cloudinary: ^2.11.0`) is not imported in `src/`. | Codebase uses `next-cloudinary` (`CldUploadWidget`). Backend SDK is currently unused in API routes. | **MEDIUM** | **REVIEW** (Retain if future server-side signed uploads/asset deletion are planned, otherwise safe to prune) |
| `CLAUDE.md` | Doc Pointer | Contains only `@AGENTS.md` (11 bytes). | Redundant alias pointing to `AGENTS.md`. | **LOW** | **KEEP / REVIEW** (Harmless 11-byte file) |
| `firebase-tools` (DevDep) | Dev Dependency | Full Firebase CLI binary installed as a local project devDependency (`^15.30.2`). | CLI is usually run globally or via `npx firebase`. | **LOW** | **KEEP** (Enables local `npx firebase` executions without global install) |

---

## 4. Code & Type Refactoring Findings

During baseline build testing, three type definition inconsistencies were discovered and resolved:
1. **Firebase Singleton Nullability**: `auth` and `db` in `src/lib/firebase/config.ts` were typed as `Auth | null` and `Firestore | null`, causing TypeScript TS2769 errors in callers (`collection(db, ...)`). Resolved with explicit type assertions.
2. **Quick-Play Game Inference**: In `src/app/api/public-games/quick-play/route.ts`, `gameToJoin` was inferred as `null`, preventing access to dynamic properties (`creatorId`, `potentialTotalStack`). Resolved with explicit typing (`let gameToJoin: any = null;`).
3. **Next.js 16 Webpack / Turbopack Interop**: `nextConfig` required an explicit `turbopack: {}` configuration to avoid runtime WorkerErrors when using custom dev webpack configurations.
