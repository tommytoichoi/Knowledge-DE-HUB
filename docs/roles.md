# Roles & access

> Status (2026-12-12): real email/password sign-in, PostgreSQL sessions and backend role middleware are implemented. Accounts are provisioned by CLI; self sign-up remains ACCT-01.
>
> The F1 access rollout opens the shelf/reader to guest previews and enforces guest/member/plan access on the API. Policy edits are drafts until published. See [ADR-0007](adr/0007-published-reading-access.md), [content-flow](content-flow.md) and the current validation status in [admin-content-flow](admin-content-flow.md).

## Audiences

Reading and admin areas remain separate. Authentication endpoints serve both account roles.

| Audience | Who | Can open |
|---|---|---|
| **Guest** | not signed in | shelf `/`, permitted previews in `/books/:slug`, and `/login`; account gates protect the remaining content |
| **User** (Learner) | role `user` | shelf `/`, reader `/books/:slug` according to current plan entitlement, user area `/me/*` |
| **Admin** | role `admin` | admin area `/admin/*` only: monitoring, content management, user management. **No reading area.** |

## Route map

| Path | Access | Layout | Page |
|---|---|---|---|
| `/login` | guest | — | `pages/login-page.tsx` |
| `/` | guest or user | — | `pages/shelf-page.tsx` (user home) |
| `/books/:bookSlug` | guest or user | — | `pages/book-page.tsx` |
| `/me` | user | `layouts/user-layout.tsx` | `pages/user/user-home-page.tsx` |
| `/admin` | admin | `layouts/admin-layout.tsx` (sidebar) | `pages/admin/admin-home-page.tsx` |
| anything else | — | — | 404 |

Guards live in [`frontend/src/router.tsx`](../frontend/src/router.tsx). The shelf and reader accept guests and learners; an admin opening them is redirected to `/admin`. Private `/me` routes still require a learner account, and `/admin` requires admin. A guest requesting a private route goes to `/login?redirect=<where you were>`; a learner requesting `/admin` returns to the shelf.

A learner's role and plan are different concepts. `role=user` permits the learner area;
`preview/member/plan` is a chapter content policy. Free members can read `preview` and
`member` chapters. Eligible active plans also grant `plan` chapters. The backend derives
current entitlement from the database for each content request; neither a UI selection
nor a plan badge authorizes access. The plan/upgrade UI is not part of this F1 delivery.

## Adding a page to a role

1. Create the page, e.g. `frontend/src/pages/admin/admin-books-page.tsx`.
2. Add a child route under `adminRoute` (or `userRoute`) in `router.tsx`:
   ```ts
   const adminBooksRoute = createRoute({ getParentRoute: () => adminRoute, path: '/books', component: AdminBooksPage })
   // …and add it to adminRoute.addChildren([...])
   ```
3. Add a nav item in [`frontend/src/config/navigation.ts`](../frontend/src/config/navigation.ts)
   (`ADMIN_NAV` / `USER_NAV`). The sidebar / top nav pick it up automatically.

## Auth today — server session cookie

[`auth-provider.tsx`](../frontend/src/auth/auth-provider.tsx) loads `/auth/me` before private
routes mount. It refreshes the session on focus/visibility changes; server failures offer
retry instead of being treated as a signed-out result. Login/logout are asynchronous and
the obsolete `dehub.session` localStorage key is removed. See [auth-flow.md](auth-flow.md).

The API issues a 14-day `HttpOnly`, `SameSite=Lax` cookie (`Secure` with `APP_ENV=prod`):

| Method | Path | Body | Response |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | `{ "email", "password" }` | `200 { "id", "name", "role" }` + `Set-Cookie` · `401` |
| `POST` | `/api/v1/auth/logout` | — | `204`, clears the cookie |
| `GET` | `/api/v1/auth/me` | — | `200 { "id", "name", "role" }` · `401` when signed out |

`role` is `"admin"` or `"user"`. **The frontend guards are only for UX — the API must enforce the
same isolation itself: learner reads reject admins, private user endpoints require learners, and admin endpoints reject guests/users.**

The implemented `users` and `sessions` tables are in `backend/migrations/00001_init.sql`.
The API reloads active status and role from PostgreSQL; client role state is not authorization.
Read endpoints use optional sessions plus reader-tier policy; private user and admin content endpoints retain their role guards. Admin books/screens: [admin-content-flow.md](admin-content-flow.md).
