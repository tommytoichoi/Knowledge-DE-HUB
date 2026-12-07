import { useState, type FormEvent } from 'react'
import { adminContent, fieldsFor } from './api'
import { useContentMutation } from './queries'
import {
  action,
  control,
  DeleteDialog,
  ErrorNotice,
  Field,
  primaryAction,
} from './components'
import type {
  AdminBookDetail,
  AdminChapter,
  ChapterInput,
  PublicationStatus,
} from './types'
const draftOf = (chapter?: AdminChapter) => ({
  slug: chapter?.slug ?? '',
  title: chapter?.title ?? '',
  level: chapter?.level ?? '',
  tags: chapter?.tags.join(', ') ?? '',
  bodyMd: chapter?.bodyMd ?? '',
  status: chapter?.status ?? ('draft' as PublicationStatus),
})
export function ChapterForm({
  book,
  chapter,
  dirty,
  onDirty,
  canDiscard,
  reloadBook,
  onSaved,
  onDeleted,
}: {
  book: AdminBookDetail
  chapter?: AdminChapter
  dirty: boolean
  onDirty: (value: boolean) => void
  canDiscard: () => boolean
  reloadBook: () => Promise<AdminBookDetail>
  onSaved: (chapter: AdminChapter) => void
  onDeleted: () => void
}) {
  const [base, setBase] = useState(chapter),
    [parentVersion, setParentVersion] = useState(book.updatedAt),
    [draft, setDraft] = useState(() => draftOf(chapter)),
    [deleting, setDeleting] = useState(false),
    [loadError, setLoadError] = useState<Error | null>(null)
  const mutation = useContentMutation((value: ReturnType<typeof draftOf>) => {
    const input: ChapterInput = {
      slug: value.slug,
      title: value.title,
      level: value.level || null,
      tags: value.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      bodyMd: value.bodyMd,
    }
    return base
      ? adminContent.updateChapter(book.slug, base.slug, {
          ...input,
          status: value.status,
          updatedAt: base.updatedAt,
        })
      : adminContent.createChapter(book.slug, {
          ...input,
          updatedAt: parentVersion,
        })
  })
  const remove = useContentMutation(() =>
    adminContent.deleteChapter(book.slug, base!.slug, base!.updatedAt),
  )
  const busy = mutation.isPending || remove.isPending,
    fields = fieldsFor(mutation.error)
  const edit = (patch: Partial<typeof draft>) => {
    const next = { ...draft, ...patch }
    setDraft(next)
    onDirty(JSON.stringify(next) !== JSON.stringify(draftOf(base)))
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    setLoadError(null)
    try {
      const saved = await mutation.mutateAsync(draft)
      setBase(saved)
      setDraft(draftOf(saved))
      onDirty(false)
      onSaved(saved)
    } catch {
      /* draft stays intact */
    }
  }
  async function refresh() {
    const wasDirty = JSON.stringify(draft) !== JSON.stringify(draftOf(base))
    if (!canDiscard()) return
    try {
      const current = await reloadBook()
      setParentVersion(current.updatedAt)
      if (base) {
        const latest = await adminContent.chapter(book.slug, base.slug)
        setBase(latest)
        setDraft(draftOf(latest))
      } else {
        onDirty(wasDirty)
      }
      mutation.reset()
      setLoadError(null)
    } catch (error) {
      onDirty(wasDirty)
      setLoadError(error as Error)
    }
  }
  async function destroy() {
    try {
      await remove.mutateAsync()
      onDirty(false)
      onDeleted()
    } catch {
      /* dialog shows the error */
    }
  }
  return (
    <section className="bento space-y-6 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-2xl">
          {base ? 'Edit chapter' : 'New chapter'}
        </h3>
        {base && (
          <button
            type="button"
            className={`${action} text-destructive`}
            disabled={dirty || busy}
            onClick={() => setDeleting(true)}
          >
            Delete chapter
          </button>
        )}
      </div>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          void save(e)
        }}
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Chapter title" error={fields.title}>
            {(id, description) => (
              <input
                id={id}
                aria-describedby={description}
                aria-invalid={!!fields.title}
                className={control}
                value={draft.title}
                onChange={(e) => edit({ title: e.target.value })}
                required
                maxLength={160}
                disabled={busy}
              />
            )}
          </Field>
          <Field label="Chapter slug" error={fields.slug}>
            {(id, description) => (
              <input
                id={id}
                aria-describedby={description}
                aria-invalid={!!fields.slug}
                className={control}
                value={draft.slug}
                onChange={(e) => edit({ slug: e.target.value })}
                required
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                maxLength={120}
                disabled={busy}
              />
            )}
          </Field>
          <Field label="Difficulty" error={fields.level}>
            {(id, description) => (
              <select
                id={id}
                aria-describedby={description}
                className={control}
                value={draft.level}
                onChange={(e) => edit({ level: e.target.value })}
                disabled={busy}
              >
                <option value="">Not specified</option>
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            )}
          </Field>
          <Field label="Tags (comma separated)" error={fields.tags}>
            {(id, description) => (
              <input
                id={id}
                aria-describedby={description}
                aria-invalid={!!fields.tags}
                className={control}
                value={draft.tags}
                onChange={(e) => edit({ tags: e.target.value })}
                disabled={busy}
              />
            )}
          </Field>
        </div>
        <Field label="Chapter content (Markdown)" error={fields.bodyMd}>
          {(id, description) => (
            <textarea
              id={id}
              aria-describedby={description}
              aria-invalid={!!fields.bodyMd}
              className={`${control} min-h-72 resize-y font-mono leading-relaxed`}
              value={draft.bodyMd}
              onChange={(e) => edit({ bodyMd: e.target.value })}
              disabled={busy}
              spellCheck={false}
            />
          )}
        </Field>
        {base ? (
          <Field label="Chapter status" error={fields.status}>
            {(id, description) => (
              <select
                id={id}
                aria-describedby={description}
                className={`${control} sm:max-w-xs`}
                value={draft.status}
                onChange={(e) =>
                  edit({ status: e.target.value as PublicationStatus })
                }
                disabled={busy}
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
              </select>
            )}
          </Field>
        ) : (
          <p className="text-sm text-muted-foreground">
            New chapters are saved as drafts. You can publish after the first
            save.
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          A chapter is visible to learners when both it and its book are
          published.
        </p>
        <ErrorNotice error={loadError ?? mutation.error} />
        <div className="flex flex-wrap gap-3">
          <button type="submit" className={primaryAction} disabled={busy}>
            {mutation.isPending
              ? 'Saving…'
              : base
                ? 'Save chapter'
                : 'Create chapter draft'}
          </button>
          <button
            type="button"
            className={action}
            disabled={busy}
            onClick={() => {
              void refresh()
            }}
          >
            Reload latest
          </button>
        </div>
      </form>
      {deleting && base && (
        <DeleteDialog
          slug={base.slug}
          label="chapter"
          description="This removes the chapter and its content permanently."
          busy={remove.isPending}
          error={remove.error}
          onDelete={() => {
            void destroy()
          }}
          onClose={() => {
            setDeleting(false)
            remove.reset()
          }}
        />
      )}
    </section>
  )
}
