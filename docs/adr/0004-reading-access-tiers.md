# ADR-0004: Three reading tiers, enforced by the API

- **Status:** Accepted
- **Date:** 2026-12-04
- **Implementation extension:** [ADR-0007](0007-published-reading-access.md) ties access edits to draft/publication snapshots and adds the local entitlement foundation required by F1.
- **Changes:** the "guest can only open `/login`" rule from [roles.md](../roles.md) (2026-11-27)

## Context

The hub will get self sign-up and plans. Guests should be able to **try** a book before creating an
account, and some content should need an account or a plan.

## Decision

Three tiers of reading access:

| Tier | Who | Can read |
|---|---|---|
| **Guest** | not signed in | the first part of each book — `books.preview_ratio` of its words (default **1/3**), cut at a paragraph boundary — plus chapters marked `preview` |
| **Member** | signed in, Free plan | everything marked `preview` or `member` |
| **Plan** | signed in with a paid-tier plan (mock payment) | everything, including chapters marked `plan` |

- Each chapter has `access_level` = `preview` | `member` | `plan` (default `member`).
- **The API decides and trims.** A locked chapter's body is never sent to the browser; the response
  says why it is locked (`sign_in` or `upgrade:<plan>`) so the UI can show the right call to action.
  Frontend gating alone would be bypassed with DevTools.
- Admins still have no reading area ([roles.md](../roles.md)); they manage content in the admin UI.

## Consequences

- ✅ Guests can discover the hub (good for the portfolio goal) without seeing paid content.
- ✅ One place (the read API) holds the rule; the reader UI only renders what it receives.
- ⚠️ The shelf and the reader become reachable for guests again (route guards change — ticket ACC-03).
- ⚠️ Truncation must be stable: the same guest always sees the same cut, and the cut must not split
  a code block or a table.
