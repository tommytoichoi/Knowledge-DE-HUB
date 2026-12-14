import { useId, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Dialog } from 'radix-ui'
import { X } from 'lucide-react'
import { useAuth } from '@/auth/auth-context'
import { adminContent } from '../api'
import { useContentMutation } from '../queries'
import { action, ErrorNotice, primaryAction } from '../components'
import type { AdminChapter, ChapterRevision, ChapterAccessLevel } from '../types'
import { accessLabel } from './access-options'
import { revisionDiff } from './revision-diff'

const labels = { published: 'Published', restored: 'Restored to draft', baseline: 'Earlier publication', imported: 'Imported publication' }
export function ChapterHistory({ book, chapter, draft, dirty, saving, onClose, onRestored, onBusy }: {
  book: string
  chapter: AdminChapter
  draft: { title: string; accessLevel: ChapterAccessLevel; level: string; tags: string; bodyMd: string }
  dirty: boolean
  saving: boolean
  onClose: () => void
  onRestored: (saved: AdminChapter) => void
  onBusy: (value: boolean) => void
}) {
  const { user } = useAuth()
  const selectorId = useId()
  const [offset, setOffset] = useState(0), [selected, setSelected] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const key = ['admin-content', user?.id, user?.role, 'revisions', book, chapter.slug]
  const history = useQuery({ queryKey: [...key, offset], queryFn: ({ signal }) => adminContent.revisions(book, chapter.slug, offset, signal), retry: false })
  const id = selected ?? history.data?.items[0]?.id
  const revision = useQuery({ queryKey: [...key, 'detail', id], enabled: !!id,
    queryFn: ({ signal }) => adminContent.revision(book, chapter.slug, id!, signal), retry: false })
  const restore = useContentMutation((revisionId: string) => adminContent.restoreRevision(book, chapter.slug, revisionId, chapter.updatedAt))
  const close = () => { if (!restore.isPending) onClose() }
  async function apply() {
    if (!id || saving) return
    onBusy(true)
    try { onRestored(await restore.mutateAsync(id)) }
    catch { /* Keep the comparison and draft on conflicts or network failures. */ }
    finally { onBusy(false); setConfirming(false) }
  }
  return <Dialog.Root open onOpenChange={open => { if (!open) close() }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" />
      <Dialog.Content className="fixed inset-3 z-50 flex min-h-0 flex-col overflow-hidden rounded-2xl border bg-background shadow-xl sm:inset-8"
        onEscapeKeyDown={e => { if (restore.isPending) e.preventDefault() }}
        onInteractOutside={e => { if (restore.isPending) e.preventDefault() }}>
        <div className="flex items-start justify-between gap-3 border-b p-5">
          <div><Dialog.Title className="font-display text-3xl">Version history</Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-muted-foreground">Compare a saved version with your current draft. Restore keeps the learner publication unchanged.</Dialog.Description></div>
          <button type="button" className={action} aria-label="Close history" disabled={restore.isPending} onClick={close}><X className="size-4" aria-hidden="true" /></button>
        </div>
        <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[260px_minmax(0,1fr)]">
          <aside className="space-y-3 border-b p-4 md:overflow-y-auto md:border-b-0 md:border-r">
            <ErrorNotice error={history.error} retry={() => { void history.refetch() }} />
            {history.isPending ? <p role="status">Loading history…</p> : history.data?.items.length === 0 ? <p className="text-sm text-muted-foreground">No versions yet. Publishing records a version here.</p> : null}
            {!!history.data?.items.length && <div className="block space-y-2 text-sm md:hidden">
              <label htmlFor={selectorId}>Saved version</label>
              <select id={selectorId} className="h-11 w-full min-w-0 rounded-xl border bg-background px-3" value={id ?? ''} disabled={restore.isPending}
                onChange={event => { setSelected(event.target.value); setConfirming(false); restore.reset() }}>
                {history.data.items.map(item => <option key={item.id} value={item.id}>{labels[item.kind]} · {new Date(item.createdAt).toLocaleString()}</option>)}
              </select>
            </div>}
            {history.data?.items.map(item => <button type="button" key={item.id} aria-pressed={id === item.id}
              className="hidden min-h-11 w-full rounded-xl border p-3 text-left md:block aria-pressed:border-primary aria-pressed:bg-primary/10 focus-visible:outline-2 focus-visible:outline-ring"
              disabled={restore.isPending} onClick={() => { setSelected(item.id); setConfirming(false); restore.reset() }}>
              <span className="block text-sm font-medium">{item.title}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{labels[item.kind]} · {item.authorName ?? 'System'}</span>
              <time className="mt-1 block text-xs text-muted-foreground" dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>
            </button>)}
            <div className="flex justify-between gap-2">
              <button type="button" className={action} disabled={!offset || restore.isPending} onClick={() => { setOffset(Math.max(0, offset - 20)); setSelected(null) }}>Newer</button>
              <button type="button" className={action} disabled={history.data?.nextOffset == null || restore.isPending} onClick={() => { setOffset(history.data!.nextOffset!); setSelected(null) }}>Older</button>
            </div>
          </aside>
          <section className="min-w-0 space-y-4 p-4 sm:p-6 md:overflow-y-auto" aria-label="Revision comparison">
            <ErrorNotice error={revision.error} retry={() => { void revision.refetch() }} />
            <ErrorNotice error={restore.error} />
            {id && revision.isPending && <p role="status">Loading version…</p>}
            {revision.data && <>
              <RevisionComparison revision={revision.data} draft={draft} />
              <div className="sticky bottom-0 space-y-3 rounded-xl border bg-background p-4">
                <p className="text-sm text-muted-foreground">Restores title, reading access, difficulty, tags and Markdown in your draft. The chapter URL, order and visibility stay as they are.{dirty && ' This replaces your unsaved draft.'}</p>
                {confirming ? <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm">Replace the current draft with this version?</span>
                  <button type="button" className={primaryAction} disabled={saving || restore.isPending} onClick={() => { void apply() }}>{restore.isPending ? 'Restoring…' : 'Confirm restore'}</button>
                  <button type="button" className={action} disabled={restore.isPending} onClick={() => setConfirming(false)}>Cancel</button>
                </div> : <button type="button" className={action} disabled={saving} onClick={() => setConfirming(true)}>Restore to draft</button>}
              </div>
            </>}
          </section>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
function RevisionComparison({ revision, draft }: { revision: ChapterRevision; draft: { title: string; accessLevel: ChapterAccessLevel; level: string; tags: string; bodyMd: string } }) {
  const lines = useMemo(() => revisionDiff(revision.bodyMd, draft.bodyMd), [revision.bodyMd, draft.bodyMd])
  const visibleLines = useMemo(() => lines.filter((line, i) => line.kind !== 'same' ||
    lines.slice(Math.max(0, i - 3), i + 4).some(neighbor => neighbor.kind !== 'same')), [lines])
  const changes = lines.filter(line => line.kind !== 'same').length
  const metadata = [
    { label: 'Title', before: revision.title, after: draft.title },
    { label: 'Reading access', before: accessLabel(revision.accessLevel ?? 'member'), after: accessLabel(draft.accessLevel) },
    { label: 'Difficulty', before: revision.level ?? '', after: draft.level },
    { label: 'Tags', before: revision.tags.join(', '), after: draft.tags },
  ]
  return <div className="space-y-4">
    <h3 className="font-medium">Saved version → current draft</h3>
    {metadata.map(item => <div key={item.label} className="rounded-xl border p-3 text-sm">
      <p className="font-medium">{item.label}</p>
      {item.before === item.after ? <p className="break-words text-muted-foreground">{item.after || 'Not specified'}</p> : <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <p className="break-words"><span className="font-medium">Saved: </span>{item.before || 'Not specified'}</p>
        <p className="break-words"><span className="font-medium">Draft: </span>{item.after || 'Not specified'}</p>
      </div>}
    </div>)}
    <p className="text-xs text-muted-foreground">− saved version · + current draft · {changes} changed lines{visibleLines.length > 400 ? ' · first 400 comparison lines shown; restore uses the complete version' : ''}</p>
    {!changes ? <p className="text-sm text-muted-foreground">Markdown matches this version.</p> :
      <pre className="max-h-[55dvh] overflow-auto rounded-xl border bg-muted/20 p-3 text-xs leading-relaxed" aria-label="Markdown differences">
        {visibleLines.slice(0, 400).map((line, index) => <div key={index} className={`min-h-[1.5em] whitespace-pre-wrap break-words ${line.kind === 'added' ? 'bg-primary/10' : line.kind === 'removed' ? 'bg-destructive/10' : 'text-muted-foreground'}`}>
          {line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '− ' : '  '}{line.text}
        </div>)}
      </pre>}
  </div>
}
