# ADR-0006: Draft autosave and chapter revision history

- Status: Accepted
- Date: 2026-12-12
- Extends ADR-0005: background saves are now allowed, but publication remains explicit.
- Original delivery scope: first-party F1 authoring with object-storage uploads and ACC/PLN access controls deferred. [ADR-0007](0007-published-reading-access.md) now adds published access controls; uploads remain deferred.

## Autosave

Existing books and chapters save their draft after 1.8 seconds without an edit.
Creation and URL/slug changes require the Save draft button. The same versioned
PATCH API is used for both manual and automatic saves; neither publishes content.
A title temporarily left blank does not schedule autosave.

Only one save runs at a time. Authors can continue writing; an acknowledgement only
marks its own snapshot saved and never replaces subsequent edits. Further changes
schedule another save. Publish, restore, delete and reorder serialize with saves.
Leaving while dirty still requires the existing unsaved-changes confirmation.

Network, validation, authorization and conflict errors pause autosave. There is no
background retry loop. Manual Save draft retries; Reload latest explicitly replaces
the local draft after confirmation and resets the paused state. No draft is stored
in browser storage. A page close before a successful save can still lose local edits.

## Revisions

Migration 00004 creates immutable chapter snapshots with title, difficulty, tags,
Markdown, actor name/ID, kind and timestamp. Existing publication copies are captured
once as `baseline`, without inventing historical authors or versions. An AFTER
INSERT/UPDATE trigger on chapter_publications records every subsequent release,
including intentional imports. Admin writes provide a transaction-local actor ID;
imports are labelled `imported`. Ordinary autosaves create no history entries.

History is admin-only, scoped to book/chapter, and paginated in groups of 20 without
returning full Markdown in the listing. A detail endpoint returns one snapshot.
The UI compares snapshot metadata and Markdown to the current local draft. Line diff
work is bounded; large replacements use a complete linear before/after diff, and the
UI shows at most 400 comparison lines. Restore always uses the full stored snapshot.

Restore requires confirmation and the current chapter updatedAt. It updates only
editable content, retains the URL, order and visibility, and records a `restored`
snapshot and audit entry in the same transaction. It never updates chapter_publications.
The restored draft must be explicitly published to affect readers. Stale and wrong-parent
requests cannot overwrite another version. An audit failure rolls back both content
and its history entry. Deleting a chapter cascades its history as well.

## Editor and ordering

Chapter drag sorting uses the existing versioned reorder API. Up/down buttons remain
available for keyboard, touch and non-drag interaction. Ordering continues to apply
immediately, independently of publication, as established in ADR-0005.

Link/image insertion accepts an existing HTTP(S) URL or a local absolute path.
This requires no storage provider or upload service. Executable/data URLs are rejected;
labels are escaped as Markdown. Local file uploads remain deferred.
