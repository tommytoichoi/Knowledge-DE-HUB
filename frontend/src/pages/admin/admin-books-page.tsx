import { useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowDown, ArrowUp, Library, Plus } from 'lucide-react'
import { EmptyState, PageHeader } from '@/components/empty-state'
import { ContentLoading } from '@/features/content/content-state'
import {
  action,
  control,
  ErrorNotice,
  primaryAction,
  Status,
} from '@/features/admin-content/components'
import { NewBookDialog } from '@/features/admin-content/book-form'
import { useNotice } from '@/features/admin-content/hooks'
import {
  moveItem,
  useAdminBooks,
  useReorderBooks,
} from '@/features/admin-content/queries'

export function AdminBooksPage() {
  const query = useAdminBooks(),
    reorder = useReorderBooks(),
    navigate = useNavigate(),
    { notify, toast } = useNotice()
  const [search, setSearch] = useState(''),
    [creating, setCreating] = useState(false)
  const books = query.data ?? [],
    term = search.toLocaleLowerCase().trim(),
    shown = books.filter((b) =>
      `${b.title} ${b.slug}`.toLocaleLowerCase().includes(term),
    )
  async function move(index: number, direction: -1 | 1) {
    try {
      await reorder.mutateAsync(moveItem(books, index, direction))
      notify('Shelf order saved.')
    } catch {
      /* error and rollback are handled by the mutation */
    }
  }
  return (
    <>
      <PageHeader eyebrow="Content" title="Books">
        <button
          className={primaryAction}
          type="button"
          disabled={reorder.isPending}
          onClick={() => setCreating(true)}
        >
          <Plus className="size-4" aria-hidden="true" />
          New book
        </button>
      </PageHeader>
      <p className="mb-6 max-w-2xl text-muted-foreground">
        Manage the shelf, prepare chapters and choose what learners can read.
      </p>
      {query.isPending ? (
        <ContentLoading label="Loading admin books…" />
      ) : query.error ? (
        <ErrorNotice
          error={query.error}
          retry={() => {
            void query.refetch()
          }}
        />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div className="w-full max-w-sm space-y-2">
              <label htmlFor="book-search" className="text-sm font-medium">
                Search books
              </label>
              <input
                id="book-search"
                type="search"
                className={control}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Title or slug"
              />
            </div>
            <p role="status" className="text-sm text-muted-foreground">
              {shown.length} of {books.length} books
            </p>
          </div>
          {term && (
            <p className="mb-4 text-sm text-muted-foreground">
              Clear search to reorder the full shelf.
            </p>
          )}
          <ErrorNotice error={reorder.error} />
          {shown.length ? (
            <div className="bento mt-4 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <caption className="sr-only">
                  Books including drafts, in shelf order
                </caption>
                <thead className="border-b bg-muted/40 text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-5 py-4">
                      Book
                    </th>
                    <th scope="col" className="px-3 py-4">
                      Chapters
                    </th>
                    <th scope="col" className="px-3 py-4">
                      Status
                    </th>
                    <th scope="col" className="px-3 py-4">
                      Updated
                    </th>
                    <th scope="col" className="px-3 py-4 text-right">
                      Shelf order
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {shown.map((book) => {
                    const i = books.findIndex((b) => b.id === book.id)
                    return (
                      <tr key={book.id} className="hover:bg-muted/20">
                        <td className="px-5 py-4">
                          <Link
                            to="/admin/books/$bookSlug"
                            params={{ bookSlug: book.slug }}
                            className="flex items-center gap-4 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                          >
                            <span
                              aria-hidden="true"
                              className="flex h-16 w-12 shrink-0 items-end overflow-hidden rounded-r-md border-l-4 border-black/20 p-1.5 shadow-sm"
                              style={{
                                background: book.coverColor,
                                color: book.coverTextColor,
                              }}
                            >
                              {book.coverImageUrl ? (
                                <img
                                  src={book.coverImageUrl}
                                  alt=""
                                  className="size-full object-cover"
                                />
                              ) : (
                                <span className="line-clamp-3 font-display text-xs">
                                  {book.title}
                                </span>
                              )}
                            </span>
                            <span>
                              <span className="block font-medium">
                                {book.title}
                              </span>
                              <span className="block text-xs text-muted-foreground">
                                {book.slug}
                              </span>
                            </span>
                          </Link>
                        </td>
                        <td className="px-3 py-4 tabular-nums">
                          {book.chapterCount}
                        </td>
                        <td className="px-3 py-4">
                          <Status value={book.status} />
                        </td>
                        <td className="px-3 py-4 text-muted-foreground">
                          <time dateTime={book.updatedAt}>
                            {new Date(book.updatedAt).toLocaleDateString()}
                          </time>
                        </td>
                        <td className="px-3 py-4">
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              aria-label={`Move ${book.title} up`}
                              className={`${action} w-11 px-0`}
                              disabled={!!term || reorder.isPending || i === 0}
                              onClick={() => {
                                void move(i, -1)
                              }}
                            >
                              <ArrowUp className="size-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${book.title} down`}
                              className={`${action} w-11 px-0`}
                              disabled={
                                !!term ||
                                reorder.isPending ||
                                i === books.length - 1
                              }
                              onClick={() => {
                                void move(i, 1)
                              }}
                            >
                              <ArrowDown
                                className="size-4"
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={Library}
              title={term ? 'No matching books' : 'Your shelf starts here'}
              description={
                term
                  ? 'Try another title or clear the search.'
                  : 'Create a draft book, then add its first chapter.'
              }
            />
          )}
        </>
      )}
      {creating && (
        <NewBookDialog
          onClose={() => setCreating(false)}
          onCreated={(book) => {
            setCreating(false)
            void navigate({
              to: '/admin/books/$bookSlug',
              params: { bookSlug: book.slug },
            })
          }}
        />
      )}
      {toast}
    </>
  )
}
