# ADR-0005: Separate author drafts from learner publications

- Status: Accepted
- Date: 2026-12-09
- Updated behavior: [ADR-0006](0006-draft-autosave-and-revisions.md) adds draft-only autosave and history; the original no-autosave delivery below is historical.
- Decision: typing, saving a draft and publishing are three separate actions.

## Why

An author needs to preview changes without releasing unfinished content. Saving a
chapter which is already published must preserve the existing learner version,
including its title, tags, difficulty, Markdown and URL. The same applies to book
metadata, cover and URL. Saving a draft must not hide the existing publication.

## Data and behavior

- `books` / `chapters` remain the editable source. Their status controls visibility.
- `book_publications` / `chapter_publications` store the last explicitly published
  content, by immutable parent ID. Published slugs have their own unique constraints.
- Learner queries read `published_books` / `published_chapters` views. Both book and
  chapter must be published. Draft fields never fall back into a learner response.
- Admin DTOs include `publishedAt` and `hasUnpublishedChanges`, computed from content
  rather than timestamps, so a reorder alone does not create a content draft.
- PATCH saves draft fields and keeps visibility; PATCH `status` is rejected. Separate
  POST publish/unpublish actions accept `updatedAt` of the saved draft. Publishing
  another admin's newer draft with a stale version returns 409.
- The UI requires saving first, then enables Publish. Typing only changes local state
  and preview. No autosave and no HTTP mutation while typing.
- Book publication releases only book metadata/cover; chapter publication releases
  only that chapter. Publishing a chapter never releases pending book-cover edits.
- Slug edits remain private until Publish. The old public URL works until cutover;
  no redirects are introduced. A conflicting published slug returns 409 atomically.
- Unpublish intentionally hides a resource while retaining both draft and snapshot.
  Confirmed deletion removes both copies. Existing explicit reorder actions still
  apply to shelf/chapter order immediately; ordering is not versioned content here.
- Each publication update and its audit commit in one transaction with existing
  admin/import locks. Failures leave the previous learner version intact.

## Migration and import

Migration 00003 copies every current published version before switching read views;
it does not overwrite drafts or change IDs. Down refuses to remove snapshots when
that would expose an outstanding published-resource draft through the old schema.

Default ingest still preserves existing records. New published seed rows and an
explicit overwrite publish their inputs atomically via SQL CTEs. An overwrite is
an intentional seed replacement, so it can replace a publication too.

## Boundaries

A publication snapshot is the current release, not revision history. Restore/diff
remain CNT-05. Image URL editing is supported; object-storage upload remains CNT-03.
CodeMirror/live preview and manual save/publish are implemented; autosave, image
insertion/upload, drag sorting and access-tier controls remain separate work.
