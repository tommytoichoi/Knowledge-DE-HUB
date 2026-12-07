# Roles & access

> Status (2026-12-06): real email/password sign-in, PostgreSQL sessions and backend role middleware
> are implemented (BE-06…BE-10). Accounts are provisioned by CLI; self sign-up is ACCT-01.
>
> **Planned change (2026-12-04):** guests will read a **preview** of each book (first 1/3) — three
> reading tiers guest / member / plan, enforced by the API → [ADR-0004](adr/0004-reading-access-tiers.md),
> tickets ACC-01…03 in [feature-tickets.md](feature-tickets.md). Until then the table below is what runs.

## Audiences

Reading and admin areas remain separate. Authentication endpoints serve both account roles.

| Audience | Who | Can open |
|---|---|---|
| **Guest** | not signed in | `/login` only — reading requires an account |
| **User** (Learner) | role `user` | shelf `/`, reader `/books/:slug`, user area `/me/*` |
| **Admin** | role `admin` | admin area `/admin/*` only: monitoring, content management, user management. **No reading area.** |

## Route map

| Path | Access | Layout | Page |
|---|---|---|---|
| `/login` | guest | — | `pages/login-page.tsx` |
| `/` | user | — | `pages/shelf-page.tsx` (user home) |
| `/books/:bookSlug` | user | — | `pages/book-page.tsx` |
| `/me` | user | `layouts/user-layout.tsx` | `pages/user/user-home-page.tsx` |
| `/admin` | admin | `layouts/admin-layout.tsx` (sidebar) | `pages/admin/admin-home-page.tsx` |
| anything else | — | — | 404 |

Guards live in [`frontend/src/router.tsx`](../frontend/src/router.tsx) (`ensureRole` in each
route's `beforeLoad`): signed out → `/login?redirect=<where you were>`; wrong role → that role's
home (an admin opening `/` lands on `/admin`, a user opening `/admin` lands on `/`).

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
same isolation itself: user endpoints reject admins, admin endpoints reject users.**

The implemented `users` and `sessions` tables are in `backend/migrations/00001_init.sql`.
The API reloads active status and role from PostgreSQL; client role state is not authorization.
Read endpoints (BE-12) and basic admin content endpoints (CNT-01 core) now use these groups. Admin books/screens: [admin-content-flow.md](admin-content-flow.md).
