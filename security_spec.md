# Firestore Security Specification (Phase 0)

## Data Invariants
1. All `/users/{uid}` and `/workspaces/meridyen-main` operations require verified authentication (`email_verified == true` or `sign_in_provider == 'password'`) AND membership in the strict studio email allowlist (Erkan & Yiğit only).
2. PII (`email`) lives exclusively in `/users/{uid}` and is readable/writable only by the owning user (`uid == request.auth.uid`).
3. Personal records (`visibility == 'personal'` on projects/notes/reminders/diagrams and all `personalMessages`) are strictly restricted to `resource.data.ownerUid == request.auth.uid`.
4. `ownerUid`, `createdAt`, and `id` are immutable after creation; timestamps must equal `request.time`.
5. Every `create` validates exact required and allowed keys (`hasAll` + `hasOnly`); every `update` runs the entity validation helper AND restricts mutations with `affectedKeys().hasOnly(...)`.
6. There is no `/invites` collection; any access to `/invites/*` or non-`meridyen-main` workspaces hits the global default-deny rule.
7. Every document ID path variable is validated with `isValidId()` (`^[a-zA-Z0-9_-]+$`, max 128 chars) on single-document operations (`get`, `create`, `update`, `delete`).

## Dirty Dozen Adversarial Payloads
1. **Unauthenticated read** of `/workspaces/meridyen-main/projects/1` → `PERMISSION_DENIED`.
2. **Unverified email write** (`email_verified: false`, non-password provider) to `/users/{uid}` → `PERMISSION_DENIED`.
3. **Unauthorized Google account** (`attacker@gmail.com`) accessing `/users/{uid}` or `/workspaces/meridyen-main` → `PERMISSION_DENIED`.
4. **Cross-user PII read** of `/users/otherUid` → `PERMISSION_DENIED`.
5. **Shadow field injection** on project create (`isAdmin: true`) → `PERMISSION_DENIED`.
6. **Identity spoofing** on note create (`ownerUid: "victimUid"`) → `PERMISSION_DENIED`.
7. **Immutable field tampering** on stage update (changing `ownerUid` or `createdAt`) → `PERMISSION_DENIED`.
8. **Personal note leak** (`list`/`get` on another user's `visibility: 'personal'` note) → `PERMISSION_DENIED`.
9. **Personal assistant chat leak** (`get`/`list` on another user's `personalMessages`) → `PERMISSION_DENIED`.
10. **Invite collection access** (read/write on `/invites/*`) → `PERMISSION_DENIED`.
11. **Oversized ID poisoning** (`projectId` > 128 chars or containing spaces/symbols) → `PERMISSION_DENIED`.
12. **Client-forged timestamp** (`createdAt: 2020-01-01`) on create → `PERMISSION_DENIED`.
