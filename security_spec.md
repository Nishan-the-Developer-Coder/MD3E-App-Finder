# Security Specification — MD3E App Finder (Firestore)

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document lives under `/users/{userId}` where `userId == request.auth.uid`. No user may read, list, create, update, or delete another user's profile, bookmarks, search history, or preferences.
2. **Master Gate Parent Integrity**: Subcollection writes under `/users/{userId}/savedApps`, `/users/{userId}/history`, and `/users/{userId}/preferences` require the parent `/users/{userId}` document to exist.
3. **Verified Identity**: All create, update, and delete operations require an authenticated Google account with `request.auth.token.email_verified == true`.
4. **Immutable Ownership & Timestamps**: `uid`, `ownerId`, and `createdAt` cannot be modified after creation. `createdAt` and `updatedAt` must equal `request.time`.
5. **Bounded Native Schemas**: No arbitrary shadow fields (`hasOnly` + `hasAll`), no JSON string blobs, strict string length limits, and bounded list sizes (`apps <= 15`, `excludedNotes <= 15`, `searchQueriesUsed <= 15`, `sources <= 30`, `md3eElements <= 10`, `features <= 20`).
6. **Zero PII Duplication**: User email addresses are never stored in Firestore documents; only `uid`, `displayName`, optional `photoURL`, and `theme` are stored in the private profile document.

## 2. The "Dirty Dozen" Rejection Payloads
1. **Unauthenticated read/write**: Reading `/users/alice/savedApps/app1` with `auth == null` → `PERMISSION_DENIED`.
2. **Cross-user bookmark read**: Bob reading `/users/alice/savedApps/app1` → `PERMISSION_DENIED`.
3. **Cross-user history list**: Bob listing `/users/alice/history` → `PERMISSION_DENIED`.
4. **Unverified email write**: Alice with `email_verified: false` creating `/users/alice` → `PERMISSION_DENIED`.
5. **Owner ID spoofing**: Alice creating `/users/alice/savedApps/a1` with `{ ownerId: "bob", ... }` → `PERMISSION_DENIED`.
6. **Shadow/ghost field injection**: Alice creating `/users/alice` with extra `{ isAdmin: true }` → `PERMISSION_DENIED`.
7. **Immutable owner mutation**: Alice updating `/users/alice/savedApps/a1` to change `ownerId` → `PERMISSION_DENIED`.
8. **Client-forged timestamp**: Alice creating `/users/alice/history/h1` with `createdAt: "2020-01-01T00:00:00Z"` (not `request.time`) → `PERMISSION_DENIED`.
9. **ID poisoning**: Alice writing `/users/alice/savedApps/<200-char-invalid-chars>` → `PERMISSION_DENIED`.
10. **Oversized array / Denial of Wallet**: Alice writing `/users/alice/history/h1` with `apps.size() == 50` → `PERMISSION_DENIED`.
11. **Value poisoning on update**: Alice updating `/users/alice/preferences/matcher` with `{ customKeywords: 12345 }` → `PERMISSION_DENIED`.
12. **Orphaned subcollection write**: Alice creating `/users/alice/savedApps/a1` before `/users/alice` exists → `PERMISSION_DENIED`.
