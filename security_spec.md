# Brain Castle Firestore Security Spec

## Data Invariants
1. Every user document, private PII record, synced memory, and synced relationship is strictly isolated to `request.auth.uid == userId` with verified email (`request.auth.token.email_verified == true`).
2. `ownerId` and `uid` fields must match `request.auth.uid` on create and remain immutable on update.
3. `createdAt` is server-validated (`request.time`) and immutable on update; `updatedAt` must equal `request.time`.
4. `sharedMemories/{shareId}` contains zero PII (`email` forbidden) and can only be created, updated, or deleted by its `ownerId`.
5. Unbounded lists are rejected (`tags.size() <= 20`) and every string/ID has explicit `.size()` and regex bounds.

## Dirty Dozen Payloads (Must All Return PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/u1/memories/m1`.
2. Authenticated user `u2` reading `/users/u1/private/info` (PII cross-tenant read).
3. Authenticated user `u2` listing `/users/u1/memories` (cross-tenant list).
4. Creating `/users/u1/memories/m1` with `ownerId: "u2"` (identity spoofing).
5. Creating `/users/u1/memories/m1` with unverified email token (`email_verified: false`).
6. Creating `/users/u1/memories/m1` with ghost field `isAdmin: true` (shadow field injection).
7. Updating `/users/u1/memories/m1` changing `ownerId` or `createdAt` (immutable field mutation).
8. Creating `/users/u1/memories/m1` with `id` > 128 chars or special characters `../admin` (ID poisoning).
9. Creating `/users/u1/memories/m1` with `tags` array of 25 items (> 20 limit).
10. Creating `/users/u1/memories/m1` with `content` > 20,000 chars (DoW payload).
11. Updating `/sharedMemories/s1` owned by `u1` from user `u2`.
12. Deleting `/sharedMemories/s1` owned by `u1` from user `u2`.
