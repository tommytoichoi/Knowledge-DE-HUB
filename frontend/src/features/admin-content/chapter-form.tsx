import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { adminContent, fieldsFor } from './api'
import { useContentMutation } from './queries'
import { action, control, DeleteDialog, ErrorNotice, Field } from './components'
import { PublicationControls } from './authoring/publication-controls'
import { MarkdownEditor } from './authoring/markdown-editor'
import { useDraftAutosave } from './authoring/use-draft-autosave'
import { AutosaveStatus } from './authoring/autosave-status'
import { ChapterHistory } from './authoring/chapter-history'
import { ACCESS_OPTIONS } from './authoring/access-options'
import { ChapterPreview } from './authoring/chapter-preview'
import { mergeSourceRanges } from '@/reader/source-ranges'
import type { VisiblePageSource } from '@/reader/types'
import type { Note } from '@/features/content/types'
import type { AdminBookDetail, AdminChapter, ChapterInput, ChapterAccessLevel } from './types'
const draftOf = (chapter?: AdminChapter) => ({
  slug: chapter?.slug ?? '',
  title: chapter?.title ?? '',
  accessLevel: chapter?.accessLevel ?? 'member',
  level: chapter?.level ?? '',
  tags: chapter?.tags.join(', ') ?? '',
  bodyMd: (chapter?.bodyMd ?? '').replace(/\r\n?/g, '\n'),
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
  onBusyChange,
}: {
  book: AdminBookDetail
  onBusyChange?: (busy: boolean) => void
  chapter?: AdminChapter
  dirty: boolean
  onDirty: (value: boolean) => void
  canDiscard: () => boolean
  reloadBook: () => Promise<AdminBookDetail>
  onSaved: (
    chapter: AdminChapter,
    operation?: 'draft' | 'publish' | 'unpublish' | 'restore',
  ) => void
  onDeleted: () => void
}) {
  const [base, setBase] = useState(chapter),
    [parentVersion, setParentVersion] = useState(book.updatedAt),
    [draft, setDraft] = useState(() => draftOf(chapter)),
    [deleting, setDeleting] = useState(false),
    [loadError, setLoadError] = useState<Error | null>(null),
    [historyOpen, setHistoryOpen] = useState(false),
    [restoring, setRestoring] = useState(false),
    [reloading, setReloading] = useState(false),
    [mobile, setMobile] = useState<'edit' | 'preview'>('edit'),
    editorId = useId()
  const mutation = useContentMutation((value: typeof draft) => {
    const input: ChapterInput = {
      slug: value.slug,
      title: value.title,
      accessLevel: value.accessLevel,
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
          updatedAt: base.updatedAt,
        })
      : adminContent.createChapter(book.slug, {
          ...input,
          updatedAt: parentVersion,
        })
  })
  const publication = useContentMutation((publish: boolean) =>
    publish
      ? adminContent.publishChapter(book.slug, base!.slug, base!.updatedAt)
      : adminContent.unpublishChapter(book.slug, base!.slug, base!.updatedAt),
  )
  const remove = useContentMutation(() =>
    adminContent.deleteChapter(book.slug, base!.slug, base!.updatedAt),
  )
  const locked = publication.isPending || remove.isPending || restoring || reloading
  const draftRef = useRef(draft)
  // A reorder can change the chapter version while leaving every editable field intact.
  useEffect(() => {
    if (chapter && base && chapter.position !== base.position &&
        JSON.stringify(draftOf(chapter)) === JSON.stringify(draftOf(base))) setBase(chapter)
  }, [chapter, base])
  const edit = (patch: Partial<typeof draft>) => {
    const next = { ...draft, ...patch }
    draftRef.current = next
    setDraft(next)
    onDirty(JSON.stringify(next) !== JSON.stringify(draftOf(base)))
  }
  const accept = (
    saved: AdminChapter,
    operation?: 'draft' | 'publish' | 'unpublish' | 'restore',
  ) => {
    setBase(saved)
    draftRef.current = draftOf(saved)
    setDraft(draftRef.current)
    onDirty(false)
    onSaved(saved, operation)
  }
  const autosave = useDraftAutosave({
    value: draft,
    dirty,
    enabled: !!base && draft.slug === base.slug && !locked && !historyOpen && !!draft.title.trim(),
    persist: (value: typeof draft) => mutation.mutateAsync(value),
    accept: (saved, sent) => {
      setBase(saved)
      const latest = draftRef.current
      if (latest === sent) {
        draftRef.current = draftOf(saved)
        setDraft(draftRef.current)
      }
      onDirty(JSON.stringify(draftRef.current) !== JSON.stringify(draftOf(saved)))
      // A slug change is manual; ordinary autosaves must not trigger navigation/toasts.
      if (!base || saved.slug !== base.slug) onSaved(saved, 'draft')
    },
  })
  const inputLocked = locked || (autosave.saving && (!base || draft.slug !== base.slug))
  const busy = locked || autosave.saving
  useEffect(() => {
    onBusyChange?.(locked)
    return () => onBusyChange?.(false)
  }, [locked, onBusyChange])
  const error = loadError ?? autosave.error ?? publication.error
  const fields = fieldsFor(error)
  async function save(e: FormEvent) {
    e.preventDefault()
    setLoadError(null)
    publication.reset()
    await autosave.saveNow()
  }
  async function release(publish: boolean) {
    if (!base) return
    setLoadError(null)
    mutation.reset()
    try {
      accept(
        await publication.mutateAsync(publish),
        publish ? 'publish' : 'unpublish',
      )
    } catch {
      /* saved draft remains private */
    }
  }
  async function refresh() {
    if (busy || !canDiscard()) return
    setReloading(true)
    try {
      const current = await reloadBook()
      setParentVersion(current.updatedAt)
      if (base) {
        const latest = await adminContent.chapter(book.slug, base.slug)
        setBase(latest)
        draftRef.current = draftOf(latest)
        setDraft(draftRef.current)
      } else {
        onDirty(dirty)
      }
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
  async function destroy() {
    try {
      await remove.mutateAsync()
      onDirty(false)
      onDeleted()
    } catch {
      /* keep confirmation */
    }
  }
  const [visibleSource, setVisibleSource] = useState<VisiblePageSource | null>(null)
  const onVisibleSourceChange = useCallback((value: VisiblePageSource | null) => setVisibleSource(value), [])
  const bodyOffset = /^\s*# .*\n/.exec(draft.bodyMd)?.[0].length ?? 0
  const note = useMemo<Note>(
    () => ({
      slug: base?.slug ?? 'draft-preview',
      title: draft.title || 'Untitled chapter',
      tags: [
        ...new Set(
          draft.tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        ),
      ],
      level: draft.level || undefined,
      body: draft.bodyMd.slice(bodyOffset),
    }),
    [base?.slug, draft.title, draft.tags, draft.level, draft.bodyMd, bodyOffset],
  )
  const pageHighlight = useMemo(() => {
    if (!visibleSource || visibleSource.body !== note.body || visibleSource.chapter !== note.slug) return null
    return {
      ranges: mergeSourceRanges([
        ...(visibleSource.includesTitle && bodyOffset ? [{ from: 0, to: bodyOffset }] : []),
        ...visibleSource.ranges.map(r => ({ from: r.from + bodyOffset, to: r.to + bodyOffset })),
      ]),
      label: `Preview · ${visibleSource.pages.length > 1 ? 'pages' : 'page'} ${visibleSource.pages.join('–')} of ${visibleSource.pageCount}`,
    }
  }, [visibleSource, note.body, note.slug, bodyOffset])
  const ordinal = base
    ? Math.max(
        0,
        book.chapters.findIndex((c) => c.id === base.id),
      )
    : book.chapters.length
  const words = draft.bodyMd.trim()
    ? draft.bodyMd.trim().split(/\s+/).length
    : 0
  return (
    <section className="space-y-5">
      <form
        onSubmit={(e) => {
          void save(e)
        }}
        className="space-y-5"
      >
        <div className="sticky top-16 z-10 rounded-2xl border bg-background/95 p-4 backdrop-blur">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <PublicationControls
              publication={
                base ?? { status: 'draft', hasUnpublishedChanges: false }
              }
              dirty={dirty}
              busy={busy}
              canPublish={!!base}
              saveLabel={base ? 'Save draft' : 'Create chapter draft'}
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
        <AutosaveStatus saving={autosave.saving} error={autosave.error} dirty={dirty}
          enabled={!!base && draft.slug === base.slug && !!draft.title.trim()} savedAt={autosave.savedAt}
          reason={!base ? 'Create the chapter draft to enable autosave.' : draft.slug !== base.slug ? 'Save URL changes manually.' : 'Add a chapter title to resume autosave.'} />
        {base && <button type="button" className={action} disabled={busy} onClick={() => setHistoryOpen(true)}>Version history</button>}
        <ErrorNotice error={error} />
        <div
          role="group"
          aria-label="Chapter editor view"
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
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(300px,1fr)_minmax(0,1fr)]">
          <div
            className={`space-y-5 ${mobile === 'preview' ? 'hidden xl:block' : ''}`}
          >
            <div className="bento space-y-5 p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-2xl">
                  {base ? 'Write chapter' : 'New chapter'}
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
              <Field label="Chapter title" error={fields.title}>
                {(id, description) => (
                  <input
                    id={id}
                    aria-describedby={description}
                    aria-invalid={!!fields.title}
                    className={`${control} font-display text-xl`}
                    value={draft.title}
                    onChange={(e) => edit({ title: e.target.value })}
                    required
                    maxLength={160}
                    disabled={inputLocked}
                  />
                )}
              </Field>
              <Field label="Reading access" error={fields.accessLevel}>
                {(id, description) => <div className="space-y-2">
                  <select id={id} className={control} value={draft.accessLevel}
                    onChange={event => edit({ accessLevel: event.target.value as ChapterAccessLevel })}
                    disabled={inputLocked} aria-invalid={!!fields.accessLevel}
                    aria-describedby={`${id}-help${description ? ` ${description}` : ''}`}>
                    {ACCESS_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                  <p id={`${id}-help`} className="text-xs leading-relaxed text-muted-foreground">
                    {ACCESS_OPTIONS.find(option => option.value === draft.accessLevel)?.description}
                    {' '}Access changes apply to learners after you publish this chapter.
                  </p>
                </div>}
              </Field>
              <details
                open={base ? undefined : true}
                className="rounded-xl border p-4"
              >
                <summary className="cursor-pointer text-sm font-medium">
                  Chapter details
                </summary>
                <div className="mt-4 space-y-4">
                  <Field label="Chapter slug" error={fields.slug}>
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
                  <Field label="Difficulty" error={fields.level}>
                    {(id, description) => (
                      <select
                        id={id}
                        className={control}
                        value={draft.level}
                        onChange={(e) => edit({ level: e.target.value })}
                        disabled={inputLocked}
                        aria-describedby={description}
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
                        className={control}
                        value={draft.tags}
                        onChange={(e) => edit({ tags: e.target.value })}
                        disabled={inputLocked}
                        aria-describedby={description}
                      />
                    )}
                  </Field>
                </div>
              </details>
              <div className="space-y-2">
                <label htmlFor={editorId} className="text-sm font-medium">
                  Chapter content (Markdown)
                </label>
                <MarkdownEditor
                  id={editorId}
                  value={draft.bodyMd}
                  onChange={(bodyMd) => edit({ bodyMd })}
                  disabled={inputLocked}
                  error={fields.bodyMd}
                  pageHighlight={pageHighlight}
                />
                {fields.bodyMd && (
                  <p
                    id={`${editorId}-error`}
                    className="text-sm text-destructive"
                  >
                    {fields.bodyMd}
                  </p>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {words.toLocaleString()} words ·{' '}
                {Math.max(1, Math.ceil(words / 200))} min read
              </p>
            </div>
          </div>
          <aside
            className={`min-w-0 xl:sticky xl:top-52 ${mobile === 'edit' ? 'hidden xl:block' : ''}`}
          >
            <ChapterPreview book={book} note={note} index={ordinal} onVisibleSourceChange={onVisibleSourceChange} />
            {book.status !== 'published' && (
              <p className="mt-3 text-xs text-muted-foreground">
                This book is not published yet. Learners will see this chapter
                after both are published.
              </p>
            )}
          </aside>
        </div>
      </form>
      {historyOpen && base && <ChapterHistory book={book.slug} chapter={base} draft={draft}
        dirty={dirty} saving={autosave.saving} onClose={() => setHistoryOpen(false)}
        onBusy={setRestoring} onRestored={saved => {
          autosave.reset()
          accept(saved, 'restore')
          setHistoryOpen(false)
        }} />}
      {deleting && base && (
        <DeleteDialog
          slug={base.slug}
          label="chapter"
          description="This removes both the draft and its published version permanently."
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
