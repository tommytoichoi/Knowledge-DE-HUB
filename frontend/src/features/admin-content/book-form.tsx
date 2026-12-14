import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Dialog } from 'radix-ui'
import { adminContent, fieldsFor } from './api'
import { useContentMutation } from './queries'
import { action, control, ErrorNotice, Field } from './components'
import { primaryAction } from './components'
import { useUnsavedChanges } from './hooks'
import { useDraftAutosave } from './authoring/use-draft-autosave'
import { AutosaveStatus } from './authoring/autosave-status'
import { PublicationControls } from './authoring/publication-controls'
import { BookCoverPreview } from '@/components/ui/book-cover'
import type { AdminBookDetail, BookInput, BookDraftInput } from './types'
const draftOf = (book?: AdminBookDetail) => ({
  title: book?.title ?? '',
  previewRatio: book?.previewRatio ?? 1 / 3,
  slug: book?.slug ?? '',
  subtitle: book?.subtitle ?? '',
  eyebrow: book?.eyebrow ?? '',
  coverColor: book?.coverColor ?? '#1E293B',
  coverTextColor: book?.coverTextColor ?? '#F1F5F9',
  coverImageUrl: book?.coverImageUrl ?? '',
  spineWidth: book?.spineWidth ?? 40,
  height: book?.height ?? 340,
  tilt: book?.tilt ?? 0,
})
const inputOf = (draft: ReturnType<typeof draftOf>): BookInput => ({
  title: draft.title,
  previewRatio: draft.previewRatio,
  slug: draft.slug,
  subtitle: draft.subtitle || null,
  eyebrow: draft.eyebrow || null,
})
const colour = (value: string, fallback: string) =>
  /^#[a-fA-F0-9]{6}$/.test(value) ? value : fallback
function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const values = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722
  }
  const x = lum(a),
    y = lum(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
export function BookForm({
  book,
  onDirty,
  canDiscard,
  reload,
  onSaved,
  onBusyChange,
}: {
  book: AdminBookDetail
  onBusyChange?: (busy: boolean) => void
  onDirty: (dirty: boolean) => void
  canDiscard: () => boolean
  reload: () => Promise<AdminBookDetail>
  onSaved: (
    book: AdminBookDetail,
    operation?: 'draft' | 'publish' | 'unpublish',
  ) => void
}) {
  const [base, setBase] = useState(book),
    [draft, setDraft] = useState(() => draftOf(book)),
    [loadError, setLoadError] = useState<Error | null>(null),
    [reloading, setReloading] = useState(false),
    [mobile, setMobile] = useState<'edit' | 'preview'>('edit')
  const mutation = useContentMutation((value: typeof draft) =>
    adminContent.updateBook(base.slug, {
      ...inputOf(value),
      coverColor: value.coverColor,
      coverTextColor: value.coverTextColor,
      coverImageUrl: value.coverImageUrl || null,
      spineWidth: value.spineWidth,
      height: value.height,
      tilt: value.tilt,
      updatedAt: base.updatedAt,
    } satisfies BookDraftInput & { updatedAt: string }),
  )
  const publication = useContentMutation((publish: boolean) =>
    publish
      ? adminContent.publishBook(base.slug, base.updatedAt)
      : adminContent.unpublishBook(base.slug, base.updatedAt),
  )
  const locked = publication.isPending || reloading
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftOf(base))
  const draftRef = useRef(draft)
  const edit = (patch: Partial<typeof draft>) => {
    const next = { ...draft, ...patch }
    draftRef.current = next
    setDraft(next)
    onDirty(JSON.stringify(next) !== JSON.stringify(draftOf(base)))
  }
  const accept = (
    saved: AdminBookDetail,
    operation?: 'draft' | 'publish' | 'unpublish',
  ) => {
    setBase(saved)
    draftRef.current = draftOf(saved)
    setDraft(draftRef.current)
    onDirty(false)
    onSaved(saved, operation)
  }
  const autosave = useDraftAutosave({
    value: draft, dirty,
    enabled: draft.slug === base.slug && !locked && !!draft.title.trim(),
    persist: (value: typeof draft) => mutation.mutateAsync(value),
    accept: (saved, sent) => {
      setBase(saved)
      if (draftRef.current === sent) {
        draftRef.current = draftOf(saved)
        setDraft(draftRef.current)
      }
      onDirty(JSON.stringify(draftRef.current) !== JSON.stringify(draftOf(saved)))
      if (saved.slug !== base.slug) onSaved(saved, 'draft')
    },
  })
  const error = loadError ?? autosave.error ?? publication.error
  const fields = fieldsFor(error)
  const inputLocked = locked || (autosave.saving && draft.slug !== base.slug)
  const busy = locked || autosave.saving
  useEffect(() => {
    onBusyChange?.(locked)
    return () => onBusyChange?.(false)
  }, [locked, onBusyChange])
  async function save(event: FormEvent) {
    event.preventDefault()
    setLoadError(null)
    publication.reset()
    await autosave.saveNow()
  }
  async function release(publish: boolean) {
    setLoadError(null)
    mutation.reset()
    try {
      accept(
        await publication.mutateAsync(publish),
        publish ? 'publish' : 'unpublish',
      )
    } catch {
      /* retain saved draft */
    }
  }
  async function refresh() {
    if (busy || !canDiscard()) return
    setReloading(true)
    try {
      const latest = await reload()
      setBase(latest)
      draftRef.current = draftOf(latest)
      setDraft(draftRef.current)
      onDirty(false)
      mutation.reset()
      autosave.reset()
      publication.reset()
      setLoadError(null)
    } catch (error) {
      onDirty(dirty)
      setLoadError(error as Error)
    } finally {
      setReloading(false)
    }
  }
  const bg = colour(draft.coverColor, base.coverColor),
    fg = colour(draft.coverTextColor, base.coverTextColor),
    ratio = contrast(bg, fg)
  const preview = {
    title: draft.title || 'Untitled book',
    subtitle: draft.subtitle,
    eyebrow: draft.eyebrow,
    color: bg,
    textColor: fg,
    spineW: Math.min(80, Math.max(12, draft.spineWidth)),
    h: Math.min(400, Math.max(240, draft.height)),
    rotZ: Math.min(8, Math.max(-8, draft.tilt)),
    img: /^https?:\/\//.test(draft.coverImageUrl)
      ? draft.coverImageUrl
      : undefined,
  }
  return (
    <form
      onSubmit={(e) => {
        void save(e)
      }}
      className="space-y-6"
    >
      <div className="sticky top-16 z-10 -mx-1 rounded-2xl border bg-background/95 p-4 backdrop-blur">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <PublicationControls
            publication={base}
            dirty={dirty}
            busy={busy}
            onPublish={() => {
              void release(true)
            }}
            onUnpublish={() => {
              void release(false)
            }}
          />
          <button
            type="button"
            className={`${action} text-xs`}
            disabled={busy}
            onClick={() => {
              void refresh()
            }}
          >
            {reloading ? 'Reloading…' : 'Reload latest'}
          </button>
        </div>
      </div>
      {book.updatedAt !== base.updatedAt && (
        <p role="status" className="rounded-xl border bg-muted p-3 text-sm">
          A newer version is available. Your draft is kept until you reload.
        </p>
      )}
      <AutosaveStatus saving={autosave.saving} error={autosave.error} dirty={dirty}
        enabled={draft.slug === base.slug && !!draft.title.trim()} savedAt={autosave.savedAt}
        reason={draft.slug !== base.slug ? 'Save URL changes manually.' : 'Add a book title to resume autosave.'} />
      <ErrorNotice error={error} />
      <div
        role="group"
        aria-label="Book editor view"
        className="flex gap-2 xl:hidden"
      >
        {(['edit', 'preview'] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={mobile === v}
            className={`${action} capitalize aria-pressed:bg-accent`}
            onClick={() => setMobile(v)}
          >
            {v === 'edit' ? 'Edit' : 'Preview'}
          </button>
        ))}
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(300px,.95fr)_minmax(0,1.05fr)]">
        <div
          className={`space-y-6 ${mobile === 'preview' ? 'hidden xl:block' : ''}`}
        >
          <section className="bento space-y-5 p-5 sm:p-6">
            <div>
              <h2 className="font-display text-2xl">Words on the cover</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Edit the text and see it on the book beside you.
              </p>
            </div>
            {(
              [
                { key: 'title', label: 'Book title', max: 120 },
                { key: 'subtitle', label: 'Subtitle', max: 300 },
                {
                  key: 'eyebrow',
                  label: 'Small label above the title',
                  max: 100,
                },
              ] as const
            ).map(({ key, label, max }) => (
              <Field key={key} label={label} error={fields[key]}>
                {(id, description) => (
                  <input
                    id={id}
                    aria-describedby={description}
                    aria-invalid={!!fields[key]}
                    className={control}
                    value={draft[key]}
                    onChange={(e) => edit({ [key]: e.target.value })}
                    required={key === 'title'}
                    maxLength={max}
                    disabled={inputLocked}
                  />
                )}
              </Field>
            ))}
          </section>
          <section className="bento space-y-5 p-5 sm:p-6">
            <h2 className="font-display text-2xl">Appearance</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {(
                [
                  { key: 'coverColor', label: 'Cover colour', fallback: bg },
                  { key: 'coverTextColor', label: 'Text colour', fallback: fg },
                ] as const
              ).map(({ key, label, fallback }) => (
                <Field key={key} label={label} error={fields[key]}>
                  {(id, description) => (
                    <div className="flex gap-2">
                      <input
                        type="color"
                        aria-label={`Pick ${label.toLowerCase()}`}
                        value={colour(draft[key], fallback)}
                        className="h-11 w-12 shrink-0 cursor-pointer rounded-xl border bg-transparent p-1"
                        onChange={(e) => edit({ [key]: e.target.value })}
                        disabled={inputLocked}
                      />
                      <input
                        id={id}
                        aria-describedby={description}
                        aria-invalid={!!fields[key]}
                        className={`${control} min-w-0 font-mono`}
                        value={draft[key]}
                        onChange={(e) => edit({ [key]: e.target.value })}
                        maxLength={7}
                        disabled={inputLocked}
                      />
                    </div>
                  )}
                </Field>
              ))}
            </div>
            <p
              className={`text-xs ${ratio < 4.5 ? 'text-destructive' : 'text-muted-foreground'}`}
            >
              Text contrast {ratio.toFixed(1)}:1
              {ratio < 4.5
                ? ' — use a stronger contrast for comfortable reading.'
                : ' — readable cover text.'}
            </p>
            <Field
              label="Cover image URL (optional)"
              error={fields.coverImageUrl}
            >
              {(id, description) => (
                <input
                  id={id}
                  type="url"
                  aria-describedby={description}
                  aria-invalid={!!fields.coverImageUrl}
                  className={control}
                  value={draft.coverImageUrl}
                  onChange={(e) => edit({ coverImageUrl: e.target.value })}
                  disabled={inputLocked}
                  placeholder="https://…"
                />
              )}
            </Field>
            <p className="text-xs text-muted-foreground">
              An image replaces the text on the front cover. Clear the URL to
              use your title and colours.
            </p>
            <details className="rounded-xl border p-4">
              <summary className="cursor-pointer text-sm font-medium">
                Book shape
              </summary>
              <div className="mt-4 grid grid-cols-3 gap-3">
                {(
                  [
                    {
                      key: 'spineWidth',
                      label: 'Spine width',
                      min: 12,
                      max: 80,
                      step: 1,
                    },
                    {
                      key: 'height',
                      label: 'Height',
                      min: 240,
                      max: 400,
                      step: 1,
                    },
                    { key: 'tilt', label: 'Tilt', min: -8, max: 8, step: 0.5 },
                  ] as const
                ).map(({ key, label, min, max, step }) => (
                  <Field key={key} label={label} error={fields[key]}>
                    {(id, description) => (
                      <input
                        id={id}
                        type="number"
                        className={control}
                        value={draft[key]}
                        min={min}
                        max={max}
                        step={step}
                        aria-describedby={description}
                        onChange={(e) =>
                          edit({ [key]: Number(e.target.value) })
                        }
                        disabled={inputLocked}
                      />
                    )}
                  </Field>
                ))}
              </div>
            </details>
          </section>
          <section className="bento space-y-4 p-5 sm:p-6" aria-label="Reading access settings">
            <div>
              <h2 className="font-display text-2xl">Guest preview</h2>
              <p className="mt-1 text-sm text-muted-foreground">Choose how much of the book guests can try before signing in.</p>
            </div>
            <Field label="Guest preview (%)" error={fields.previewRatio}>
              {(id, description) => <div className="space-y-2">
                <input id={id} type="number" min={0} max={100} step={0.01}
                  className={`${control} max-w-40 tabular-nums`}
                  value={Number((draft.previewRatio * 100).toFixed(2))}
                  onChange={event => edit({ previewRatio: Number(event.target.value) / 100 })}
                  disabled={inputLocked} required aria-invalid={!!fields.previewRatio}
                  aria-describedby={`${id}-help${description ? ` ${description}` : ''}`} />
                <p id={`${id}-help`} className="text-xs leading-relaxed text-muted-foreground">
                  Guests can preview up to {Number((draft.previewRatio * 100).toFixed(2))}% of the book, ending between content blocks.
                  Chapters marked Preview remain fully available. Plan chapters stay locked without an eligible plan.
                </p>
              </div>}
            </Field>
            <p className="text-xs text-muted-foreground">This setting is saved with your draft. Publish the book to apply it to learners.</p>
          </section>
          <details className="bento p-5">
            <summary className="cursor-pointer text-sm font-medium">
              Reading URL
            </summary>
            <div className="mt-4 space-y-2">
              <Field label="Book slug" error={fields.slug}>
                {(id, description) => (
                  <input
                    id={id}
                    className={control}
                    value={draft.slug}
                    onChange={(e) => edit({ slug: e.target.value })}
                    required
                    pattern="[a-z0-9]+(-[a-z0-9]+)*"
                    maxLength={120}
                    disabled={busy}
                    aria-describedby={description}
                  />
                )}
              </Field>
              <p className="break-all text-xs text-muted-foreground">
                /books/{draft.slug} — the live URL changes only after
                publishing.
              </p>
            </div>
          </details>
        </div>
        <aside
          className={`xl:sticky xl:top-52 ${mobile === 'edit' ? 'hidden xl:block' : ''}`}
        >
          <section className="bento overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
              <h2 className="text-sm font-medium">Live cover preview</h2>
              <span className="text-xs text-muted-foreground">
                Only visible to you
              </span>
            </div>
            <BookCoverPreview book={preview} />
            <p className="border-t px-5 py-4 text-center text-xs text-muted-foreground">
              The same cover used on the shelf. Draft changes appear here before
              you save.
            </p>
          </section>
        </aside>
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
