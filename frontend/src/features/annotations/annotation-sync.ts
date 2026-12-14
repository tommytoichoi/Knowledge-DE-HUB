import { annotationProblem, patchProblem, removeAnnotation, toAnnotationInput, toAnnotationPatch, upsertAnnotation } from './annotation-items.ts'
import type { Annotation, AnnotationInput, AnnotationPatch } from './types'

/*
 * Optimistic highlight changes with rollback (RDR-04). No DOM, no fetch and no query client
 * in here: the caller passes how to read and write the shown list and how to reach the API,
 * so the rules can be tested on their own.
 *
 * - `create` / `update` / `remove` change what is shown at once, then send the request.
 * - Changes to ONE highlight are sent one at a time, in the order they were made (a note
 *   typed onto a highlight that is still being created waits for its id). Different
 *   highlights do not wait for each other.
 * - What is shown for a highlight is always: what the server last confirmed + the changes
 *   still waiting. So a failure takes back exactly the failed change, and `onError` gets a
 *   short message.
 * - A new highlight has a local id until the server answers; `currentId` follows it.
 * - 401 / 403: the session is gone or the account has no highlights. Nothing more is sent;
 *   what was waiting is taken back.
 * - No method ever rejects or throws.
 */

export interface CreateRequest extends AnnotationInput {
  /** For the optimistic item only; the server sends its own. */
  chapterTitle: string
}

export interface AnnotationSyncOptions {
  /** The list shown now (`undefined` = not loaded yet, treated as empty). */
  read: () => Annotation[] | undefined
  /** Show this list. */
  write: (items: Annotation[]) => void
  create: (input: AnnotationInput) => Promise<Annotation | null>
  patch: (id: string, patch: AnnotationPatch) => Promise<Annotation | null>
  remove: (id: string) => Promise<void>
  onError: (message: string) => void
  /** Called before every optimistic change, e.g. to cancel a refetch that would undo it. */
  onChange?: () => void
  /** The shown list may no longer match the server (a reply that could not be read): fetch it again. */
  onStale?: () => void
  now?: () => string
  localId?: () => string
}

export interface AnnotationSync {
  /** Resolves when the request has an answer. `id`: the new highlight's local id, null when refused at once. */
  create(request: CreateRequest): { id: string | null; done: Promise<void> }
  update(id: string, patch: AnnotationPatch): Promise<void>
  remove(id: string): Promise<void>
  currentId(id: string): string
  /** A 401 / 403 was received: nothing is sent any more. */
  readonly stopped: boolean
}

type Op = { kind: 'create' } | { kind: 'patch'; patch: AnnotationPatch } | { kind: 'remove' }

interface Entry {
  /** Id to use in requests and in the shown list: local until created. */
  id: string
  /** What the server has (while a create is on its way: the optimistic item). Null: nothing. */
  base: Annotation | null
  queue: Op[]
  running: Promise<void> | null
}

const statusOf = (error: unknown) => (typeof error === 'object' && error !== null ? (error as { status?: unknown }).status : undefined)
const fieldsOf = (error: unknown): Record<string, unknown> => {
  const fields = typeof error === 'object' && error !== null ? (error as { fields?: unknown }).fields : undefined
  return fields && typeof fields === 'object' ? (fields as Record<string, unknown>) : {}
}

/** What to tell the reader after a failed change. Short: it is shown in one line. */
export function annotationErrorMessage(kind: Op['kind'], error: unknown): string {
  const status = statusOf(error)
  if (status === 401) return 'Your session has expired. Sign in again to keep your highlights.'
  if (status === 403) return 'This account cannot keep highlights.'
  if (kind === 'create') {
    if (status === 404) return 'This chapter can no longer be highlighted.'
    if (status === 422) {
      const fields = fieldsOf(error)
      if ('bookSlug' in fields) return 'This book has reached its limit of highlights. Remove one to add another.'
      if ('quote' in fields) return 'That selection cannot be highlighted (2000 characters at most).'
      return 'That selection cannot be highlighted.'
    }
    if (status === 0) return 'Cannot reach the server. Your highlight was not saved.'
    return 'Could not save your highlight. Please try again.'
  }
  if (kind === 'patch') {
    if (status === 404) return 'This highlight no longer exists.'
    if (status === 422) return 'That change was not accepted. A note can be 2000 characters at most.'
    if (status === 0) return 'Cannot reach the server. Your change was not saved.'
    return 'Could not save your change. Please try again.'
  }
  if (status === 0) return 'Cannot reach the server. Your highlight was not removed.'
  return 'Could not remove your highlight. Please try again.'
}

export function createAnnotationSync({
  read,
  write,
  create,
  patch,
  remove,
  onError,
  onChange,
  onStale,
  now = () => new Date().toISOString(),
  localId = (() => {
    let n = 0
    return () => `local-${Date.now().toString(36)}-${++n}`
  })(),
}: AnnotationSyncOptions): AnnotationSync {
  /** By every id a highlight has had (local and server). */
  const entries = new Map<string, Entry>()
  let stopped = false

  const say = (message: string) => {
    try {
      onError(message)
    } catch {
      /* showing a message must never turn into an unhandled rejection */
    }
  }

  /** The item as it should be shown: confirmed state + waiting changes. */
  function shown(entry: Entry): Annotation | null {
    let item = entry.base
    for (const op of entry.queue) {
      if (!item) break
      if (op.kind === 'patch') item = { ...item, ...op.patch }
      else if (op.kind === 'remove') item = null
    }
    return item
  }

  /** Put the entry's item (or its absence) into the shown list. `ids`: every id it may be listed under. */
  function show(entry: Entry, ids: readonly string[] = [entry.id]) {
    try {
      const rest = removeAnnotation(read() ?? [], ids)
      const item = shown(entry)
      write(item ? upsertAnnotation(rest, item) : rest)
    } catch {
      /* see say() */
    }
  }

  async function drain(entry: Entry) {
    while (entry.queue.length) {
      const op = entry.queue[0]
      if (stopped) {
        // nothing is sent any more: take back what was waiting
        entry.queue = []
        if (op.kind === 'create') entry.base = null
        show(entry)
        break
      }
      const sentAs = entry.id
      let message: string | null = null
      try {
        if (op.kind === 'create') {
          const saved = await create(toAnnotationInput(entry.base as Annotation))
          if (saved) {
            entry.base = saved
            entry.id = saved.id
            entries.set(saved.id, entry)
          } else onStale?.() // saved, but the reply could not be read: the list is fetched again
        } else if (op.kind === 'patch') {
          const saved = await patch(entry.id, toAnnotationPatch(op.patch))
          entry.base = saved ?? (entry.base ? { ...entry.base, ...op.patch } : null)
        } else {
          await remove(entry.id)
          entry.base = null
        }
        entry.queue.shift()
      } catch (error) {
        const status = statusOf(error)
        if (status === 401 || status === 403) stopped = true
        if (op.kind === 'remove' && status === 404) {
          // already gone: that is what was asked for
          entry.base = null
          entry.queue.shift()
        } else {
          message = annotationErrorMessage(op.kind, error)
          if (op.kind === 'create' || status === 404 || stopped) {
            // there is no highlight to change (any more): everything waiting for it is dropped
            if (op.kind === 'create' || status === 404) entry.base = null
            entry.queue = []
          } else entry.queue.shift()
        }
      }
      show(entry, sentAs === entry.id ? [entry.id] : [sentAs, entry.id])
      if (message) say(message)
    }
    entry.running = null
  }

  function submit(entry: Entry, op: Op): Promise<void> {
    try {
      onChange?.()
    } catch {
      /* see say() */
    }
    entry.queue.push(op)
    show(entry)
    entry.running ??= drain(entry)
    return entry.running
  }

  /** The entry of a shown highlight; one that is at rest takes its state from the shown list. */
  function entryOf(id: string): Entry | null {
    let entry = entries.get(id)
    const listed = (read() ?? []).find((x) => x.id === (entry?.id ?? id)) ?? null
    if (!entry) {
      if (!listed) return null
      entry = { id, base: listed, queue: [], running: null }
      entries.set(id, entry)
    } else if (!entry.running) {
      if (!listed) return null
      entry.base = listed // a refetch may have brought a newer version
    }
    return entry
  }

  const refuse = (message: string) => {
    say(message)
    return Promise.resolve()
  }
  const STOPPED = 'Your session has ended. Sign in again to change your highlights.'

  return {
    create(request) {
      if (stopped) return { id: null, done: refuse(STOPPED) }
      let problem: string | null
      try {
        problem = annotationProblem(request, (read() ?? []).length)
      } catch {
        problem = 'This passage cannot be highlighted.'
      }
      if (problem) return { id: null, done: refuse(problem) }
      const at = now()
      const id = localId()
      const optimistic: Annotation = { ...toAnnotationInput(request), id, chapterTitle: request.chapterTitle, createdAt: at, updatedAt: at }
      const entry: Entry = { id, base: optimistic, queue: [], running: null }
      entries.set(id, entry)
      return { id, done: submit(entry, { kind: 'create' }) }
    },
    update(id, change) {
      if (stopped) return refuse(STOPPED)
      const problem = patchProblem(change)
      if (problem) return refuse(problem)
      const entry = entryOf(id)
      if (!entry || !shown(entry)) return Promise.resolve() // not there (any more): nothing to change
      return submit(entry, { kind: 'patch', patch: toAnnotationPatch(change) })
    },
    remove(id) {
      if (stopped) return refuse(STOPPED)
      const entry = entryOf(id)
      if (!entry || !shown(entry)) return Promise.resolve()
      return submit(entry, { kind: 'remove' })
    },
    currentId: (id) => entries.get(id)?.id ?? id,
    get stopped() {
      return stopped
    },
  }
}
