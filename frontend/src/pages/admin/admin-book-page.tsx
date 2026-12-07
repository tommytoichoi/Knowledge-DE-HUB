import { useState } from 'react'
import { getRouteApi, Link } from '@tanstack/react-router'
import { Tabs } from 'radix-ui'
import { ArrowDown, ArrowLeft, ArrowUp, Plus } from 'lucide-react'
import { ContentLoading } from '@/features/content/content-state'
import { adminContent } from '@/features/admin-content/api'
import {
  action,
  DeleteDialog,
  ErrorNotice,
  primaryAction,
  Status,
} from '@/features/admin-content/components'
import { BookForm } from '@/features/admin-content/book-form'
import { ChapterForm } from '@/features/admin-content/chapter-form'
import { useNotice, useUnsavedChanges } from '@/features/admin-content/hooks'
import {
  moveItem,
  useAdminBook,
  useAdminChapter,
  useContentMutation,
  useReorderChapters,
} from '@/features/admin-content/queries'
import type { AdminBookDetail } from '@/features/admin-content/types'

const route = getRouteApi('/admin/books/$bookSlug')
export function AdminBookPage() {
  const { bookSlug } = route.useParams(),
    query = useAdminBook(bookSlug)
  if (query.isPending) return <ContentLoading label="Loading book…" />
  if (!query.data)
    return (
      <div className="space-y-5">
        <Link to="/admin/books" className={action}>
          Back to books
        </Link>
        <ErrorNotice
          error={query.error}
          retry={() => {
            void query.refetch()
          }}
        />
      </div>
    )
  return (
    <>
      <ErrorNotice
        error={query.error}
        retry={() => {
          void query.refetch()
        }}
      />
      <BookWorkspace
        key={query.data.id}
        book={query.data}
        reload={async () => {
          const result = await query.refetch({ throwOnError: true })
          return result.data!
        }}
      />
    </>
  )
}
function BookWorkspace({
  book,
  reload,
}: {
  book: AdminBookDetail
  reload: () => Promise<AdminBookDetail>
}) {
  const navigate = route.useNavigate(),
    [tab, setTab] = useState('details'),
    [selected, setSelected] = useState<string | null>(null),
    [deleting, setDeleting] = useState(false)
  const { dirty, setDirty, canLeave } = useUnsavedChanges(),
    { notify, toast } = useNotice(),
    reorder = useReorderChapters(book)
  const remove = useContentMutation(() =>
    adminContent.deleteBook(book.slug, book.updatedAt),
  )
  async function destroy() {
    try {
      await remove.mutateAsync()
      setDirty(false)
      await navigate({ to: '/admin/books' })
    } catch {
      /* keep confirmation open */
    }
  }
  async function move(index: number, direction: -1 | 1) {
    try {
      await reorder.mutateAsync(moveItem(book.chapters, index, direction))
      notify('Chapter order saved.')
    } catch {
      /* show error and restored order */
    }
  }
  const select = (slug: string) => {
    if (canLeave()) setSelected(slug)
  }
  return (
    <>
      <Link to="/admin/books" className={`${action} mb-6`}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        Books
      </Link>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-2 font-mono text-xs uppercase tracking-widest text-muted-foreground">
            Manage book
          </p>
          <h1 className="break-words font-display text-4xl sm:text-5xl">
            {book.title}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {book.slug} · {book.chapterCount} chapters
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Status value={book.status} />
          <button
            type="button"
            className={`${action} text-destructive`}
            disabled={dirty || reorder.isPending || remove.isPending}
            onClick={() => setDeleting(true)}
          >
            Delete book
          </button>
        </div>
      </header>
      {dirty && (
        <p
          role="status"
          className="mb-5 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm"
        >
          You have unsaved changes.
        </p>
      )}
      <Tabs.Root
        value={tab}
        onValueChange={(value) => {
          if (canLeave()) {
            setTab(value)
            setSelected(null)
          }
        }}
      >
        <Tabs.List
          aria-label="Book management"
          className="mb-6 flex gap-1 overflow-x-auto border-b"
        >
          {['details', 'cover', 'chapters'].map((value) => (
            <Tabs.Trigger
              key={value}
              value={value}
              className="min-h-11 shrink-0 border-b-2 border-transparent px-5 text-sm capitalize text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring data-[state=active]:border-primary data-[state=active]:text-foreground"
            >
              {value}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="details" className="bento p-5 outline-none sm:p-7">
          <BookForm
            book={book}
            reload={reload}
            onDirty={setDirty}
            canDiscard={canLeave}
            onSaved={(saved) => {
              notify('Book saved.')
              if (saved.slug !== book.slug)
                void navigate({
                  params: { bookSlug: saved.slug },
                  replace: true,
                })
            }}
          />
        </Tabs.Content>
        <Tabs.Content
          value="cover"
          className="bento grid gap-8 p-6 outline-none sm:grid-cols-[200px_1fr] sm:p-8"
        >
          <div
            className="relative flex min-h-64 flex-col justify-between overflow-hidden rounded-r-xl border-l-8 border-black/20 p-5 shadow-lg"
            style={{ background: book.coverColor, color: book.coverTextColor }}
          >
            {book.coverImageUrl && (
              <img
                src={book.coverImageUrl}
                alt=""
                className="absolute inset-0 size-full object-cover"
              />
            )}
            <p className="relative text-xs uppercase tracking-widest">
              {book.eyebrow}
            </p>
            <div className="relative">
              <p className="font-display text-3xl">{book.title}</p>
              <p className="mt-3 text-sm opacity-80">{book.subtitle}</p>
            </div>
            <span className="relative text-xs uppercase tracking-widest">
              DE Hub
            </span>
          </div>
          <div className="space-y-4">
            <h2 className="font-display text-3xl">Current cover</h2>
            <p className="max-w-prose text-muted-foreground">
              This is the cover used on the learner shelf. Edit the title,
              subtitle and label in Details. Colour controls and image uploads
              are coming next.
            </p>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-muted-foreground">Cover colour</dt>
                <dd className="mt-1 font-mono">{book.coverColor}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Text colour</dt>
                <dd className="mt-1 font-mono">{book.coverTextColor}</dd>
              </div>
            </dl>
          </div>
        </Tabs.Content>
        <Tabs.Content value="chapters" className="space-y-6 outline-none">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-3xl">Chapters</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Order here is the order in the reader.
              </p>
            </div>
            <button
              type="button"
              className={primaryAction}
              disabled={reorder.isPending}
              onClick={() => select('__new__')}
            >
              <Plus className="size-4" aria-hidden="true" />
              Add chapter
            </button>
          </div>
          <ErrorNotice error={reorder.error} />
          {book.chapters.length ? (
            <ol className="bento divide-y overflow-hidden">
              {book.chapters.map((chapter, i) => (
                <li
                  key={chapter.id}
                  className="flex items-center gap-2 px-3 py-3 sm:gap-4 sm:px-5"
                >
                  <span className="w-6 shrink-0 font-mono text-xs text-muted-foreground">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    className="min-h-11 min-w-0 flex-1 rounded-lg px-2 text-left focus-visible:outline-2 focus-visible:outline-ring"
                    disabled={reorder.isPending}
                    onClick={() => select(chapter.slug)}
                  >
                    <span className="block break-words text-sm font-medium">
                      {chapter.title}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {chapter.written
                        ? chapter.slug
                        : 'Content not written yet'}
                    </span>
                  </button>
                  <Status value={chapter.status} />
                  <div className="flex shrink-0 gap-1">
                    <button
                      className={`${action} w-11 px-0`}
                      type="button"
                      aria-label={`Move ${chapter.title} up`}
                      disabled={dirty || reorder.isPending || i === 0}
                      onClick={() => {
                        void move(i, -1)
                      }}
                    >
                      <ArrowUp className="size-4" aria-hidden="true" />
                    </button>
                    <button
                      className={`${action} w-11 px-0`}
                      type="button"
                      aria-label={`Move ${chapter.title} down`}
                      disabled={
                        dirty ||
                        reorder.isPending ||
                        i === book.chapters.length - 1
                      }
                      onClick={() => {
                        void move(i, 1)
                      }}
                    >
                      <ArrowDown className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="bento p-6 text-muted-foreground">
              No chapters yet. Add the first one to start writing.
            </p>
          )}
          {selected === '__new__' ? (
            <ChapterForm
              key="new-chapter"
              book={book}
              dirty={dirty}
              onDirty={setDirty}
              canDiscard={canLeave}
              reloadBook={reload}
              onSaved={(chapter) => {
                setSelected(chapter.slug)
                notify('Chapter draft created.')
              }}
              onDeleted={() => setSelected(null)}
            />
          ) : (
            selected && (
              <ExistingChapter
                key={selected}
                book={book}
                slug={selected}
                dirty={dirty}
                onDirty={setDirty}
                canDiscard={canLeave}
                reloadBook={reload}
                onSaved={(chapter) => {
                  setSelected(chapter.slug)
                  notify('Chapter saved.')
                }}
                onDeleted={() => {
                  setSelected(null)
                  notify('Chapter deleted.')
                }}
              />
            )
          )}
        </Tabs.Content>
      </Tabs.Root>
      {deleting && (
        <DeleteDialog
          slug={book.slug}
          label="book"
          description={`This permanently deletes this book and all ${book.chapterCount} chapters.`}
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
      {toast}
    </>
  )
}
function ExistingChapter({
  slug,
  ...props
}: Omit<React.ComponentProps<typeof ChapterForm>, 'chapter'> & {
  slug: string
}) {
  const query = useAdminChapter(props.book.slug, slug)
  if (query.isPending) return <ContentLoading label="Loading chapter…" />
  if (!query.data)
    return (
      <ErrorNotice
        error={query.error}
        retry={() => {
          void query.refetch()
        }}
      />
    )
  return (
    <>
      <ErrorNotice
        error={query.error}
        retry={() => {
          void query.refetch()
        }}
      />
      <ChapterForm {...props} chapter={query.data} />
    </>
  )
}
