# ADR-0007: Publish reading access with the content

- Status: Accepted
- Date: 2026-12-12
- Extends: [ADR-0004](0004-reading-access-tiers.md), [ADR-0005](0005-drafts-and-publications.md), [ADR-0006](0006-draft-autosave-and-revisions.md).
- Scope: finish admin F1 without image/file uploads or an external provider.

## Context

F1's remaining local controls are the book preview ratio and chapter reading access.
A selector which only hides text in the browser would not enforce either policy.
These controls therefore include the minimum reader API and local entitlement work
needed to make the admin's published choice effective.

This does not complete self sign-up, Google sign-in, plan-management screens, mock
upgrade, payment, bookmarks, reading progress or analytics. Image/file upload and
object storage remain deliberately deferred.

## Decision

Admin books expose `previewRatio` from 0 to 1. Chapters expose `accessLevel` with
`preview`, `member` or `plan`; the default remains `member` for existing content.
The admin forms explain these values, include them in draft saves, and compare
chapter access in revision history.

Both fields belong to the author draft and the published snapshot. Changing or
saving a draft cannot change a reader's access. Book Publish releases the book's
preview ratio; chapter Publish releases that chapter's access level. A chapter
revision captures its access level. Restoring an older revision changes only the
draft and still requires a separate Publish before affecting readers.

The read API accepts guests and computes guest/member/plan access on the server.
Admins retain their separate management area and cannot use learner endpoints.
An authenticated learner's effective entitlement comes from current database state,
not a client flag or a stale session claim. The local Free/Pro foundation supplies
this policy without integrating a billing provider.

A locked response returns access metadata and only permitted content. Completely
locked chapters have an empty `bodyMd`; a partial guest preview contains only the
allowed excerpt. Full locked Markdown must not reach JSON, HTML, pagination buffers
or browser query caches. The frontend renders the API's result and a sign-in or
upgrade gate rather than downloading a full body and concealing it.

Guest truncation is based on published content in book order and keeps Markdown
blocks intact, including code fences and tables. Explicit `preview` chapters are
readable without an account; `plan` content is never included in a guest excerpt.
The exact deterministic cutoff and response contract are documented with the
implementation in [content-flow](../content-flow.md).

## Operational boundaries

- All existing version checks, admin authorization, audit and transaction rollback
  rules continue to apply to access edits and revision restore.
- The API keeps successful content responses `private, no-store`; frontend query
  caches are scoped to the session and cleared/refreshed when identity changes.
- Local plan assignment is a privileged administrative operation. It is not a
  public upgrade or a payment claim.
- Full CNT-03 still includes upload acceptance, so the whole ticket stays open
  even when all its non-upload controls are complete.
- ACC/PLN tracker entries distinguish the dependency work actually implemented
  from the broader catalog, account and upgrade features which remain pending.
