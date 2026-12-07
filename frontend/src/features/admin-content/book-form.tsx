import { useState, type FormEvent } from 'react'
import { Dialog } from 'radix-ui'
import { adminContent, fieldsFor } from './api'
import { useContentMutation } from './queries'
import {
  action,
  control,
  ErrorNotice,
  Field,
  primaryAction,
} from './components'
import { useUnsavedChanges } from './hooks'
import type { AdminBookDetail, BookInput, PublicationStatus } from './types'

const draftOf = (book?: AdminBookDetail) => ({
  title: book?.title ?? '',
  slug: book?.slug ?? '',
  subtitle: book?.subtitle ?? '',
  eyebrow: book?.eyebrow ?? '',
  status: book?.status ?? ('draft' as PublicationStatus),
})
const inputOf = (draft: ReturnType<typeof draftOf>): BookInput => ({
  title: draft.title,
  slug: draft.slug,
  subtitle: draft.subtitle || null,
  eyebrow: draft.eyebrow || null,
})
export function BookForm({
  book,
  onDirty,
  canDiscard,
  reload,
  onSaved,
}: {
  book: AdminBookDetail
  onDirty: (dirty: boolean) => void
  canDiscard: () => boolean
  reload: () => Promise<AdminBookDetail>
  onSaved: (book: AdminBookDetail) => void
}) {
  const [base, setBase] = useState(book),
    [draft, setDraft] = useState(() => draftOf(book)),
    [loadError, setLoadError] = useState<Error | null>(null)
  const mutation = useContentMutation((input: ReturnType<typeof draftOf>) =>
    adminContent.updateBook(base.slug, {
      ...inputOf(input),
      status: input.status,
      updatedAt: base.updatedAt,
    }),
  )
  const fields = fieldsFor(mutation.error),
    busy = mutation.isPending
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
      /* error is displayed, draft stays intact */
    }
  }
  async function refresh() {
    const wasDirty = JSON.stringify(draft) !== JSON.stringify(draftOf(base))
    if (!canDiscard()) return
    try {
      const latest = await reload()
      setBase(latest)
      setDraft(draftOf(latest))
      mutation.reset()
      setLoadError(null)
    } catch (error) {
      onDirty(wasDirty)
      setLoadError(error as Error)
    }
  }
  return (
    <form
      onSubmit={(e) => {
        void save(e)
      }}
      className="space-y-6"
    >
      {book.updatedAt !== base.updatedAt && (
        <p role="status" className="rounded-xl border bg-muted p-3 text-sm">
          A newer version is available. Your edits have been kept. Reload the
          latest version to review it.
        </p>
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Book title" error={fields.title}>
          {(id, description) => (
            <input
              id={id}
              aria-describedby={description}
              aria-invalid={!!fields.title}
              className={control}
              value={draft.title}
              onChange={(e) => edit({ title: e.target.value })}
              required
              maxLength={120}
              disabled={busy}
            />
          )}
        </Field>
        <Field label="Book slug" error={fields.slug}>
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
        <Field label="Subtitle" error={fields.subtitle}>
          {(id, description) => (
            <input
              id={id}
              aria-describedby={description}
              aria-invalid={!!fields.subtitle}
              className={control}
              value={draft.subtitle}
              onChange={(e) => edit({ subtitle: e.target.value })}
              maxLength={300}
              disabled={busy}
            />
          )}
        </Field>
        <Field label="Cover label" error={fields.eyebrow}>
          {(id, description) => (
            <input
              id={id}
              aria-describedby={description}
              aria-invalid={!!fields.eyebrow}
              className={control}
              value={draft.eyebrow}
              onChange={(e) => edit({ eyebrow: e.target.value })}
              maxLength={100}
              disabled={busy}
            />
          )}
        </Field>
        <Field label="Book status" error={fields.status}>
          {(id, description) => (
            <select
              id={id}
              aria-describedby={description}
              className={control}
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
      </div>
      <p className="text-sm text-muted-foreground">
        Publishing adds this book to the learner shelf. Only published chapters
        are visible. Changing the slug changes its reading URL.
      </p>
      <ErrorNotice error={loadError ?? mutation.error} />
      <div className="flex flex-wrap gap-3">
        <button className={primaryAction} type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save book'}
        </button>
        <button
          className={action}
          type="button"
          onClick={() => {
            void refresh()
          }}
          disabled={busy}
        >
          Reload latest
        </button>
      </div>
    </form>
  )
}
export function NewBookDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (book: AdminBookDetail) => void
}) {
  const [draft, setDraft] = useState(() => draftOf()),
    { setDirty, canLeave } = useUnsavedChanges()
  const mutation = useContentMutation(adminContent.createBook),
    fields = fieldsFor(mutation.error)
  const edit = (key: 'title' | 'slug', value: string) => {
    setDraft((d) => ({ ...d, [key]: value }))
    setDirty(true)
  }
  const close = () => {
    if (!mutation.isPending && canLeave()) onClose()
  }
  async function create(event: FormEvent) {
    event.preventDefault()
    try {
      const book = await mutation.mutateAsync(inputOf(draft))
      setDirty(false)
      onCreated(book)
    } catch {
      /* keep entered fields */
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" />
        <Dialog.Content
          onEscapeKeyDown={(e) => {
            if (mutation.isPending) e.preventDefault()
          }}
          onInteractOutside={(e) => {
            if (mutation.isPending) e.preventDefault()
          }}
          className="fixed left-1/2 top-1/2 z-50 w-[min(480px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 space-y-5 rounded-3xl border bg-card p-6 shadow-xl"
        >
          <Dialog.Title className="font-display text-3xl">
            New book
          </Dialog.Title>
          <Dialog.Description className="text-sm text-muted-foreground">
            Start with a draft. Add chapters before publishing it to the shelf.
          </Dialog.Description>
          <form
            className="space-y-5"
            onSubmit={(e) => {
              void create(e)
            }}
          >
            <Field label="Book title" error={fields.title}>
              {(id, description) => (
                <input
                  id={id}
                  aria-describedby={description}
                  aria-invalid={!!fields.title}
                  className={control}
                  value={draft.title}
                  onChange={(e) => edit('title', e.target.value)}
                  required
                  maxLength={120}
                  disabled={mutation.isPending}
                />
              )}
            </Field>
            <Field label="Book slug" error={fields.slug}>
              {(id, description) => (
                <input
                  id={id}
                  aria-describedby={description}
                  aria-invalid={!!fields.slug}
                  className={control}
                  value={draft.slug}
                  onChange={(e) => edit('slug', e.target.value)}
                  required
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  maxLength={120}
                  disabled={mutation.isPending}
                />
              )}
            </Field>
            <ErrorNotice error={mutation.error} />
            <div className="flex justify-end gap-3">
              <button
                type="button"
                className={action}
                onClick={close}
                disabled={mutation.isPending}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={primaryAction}
                disabled={mutation.isPending}
              >
                {mutation.isPending ? 'Creating…' : 'Create draft'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
