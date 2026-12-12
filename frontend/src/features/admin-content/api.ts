import type {
  AdminBook,
  AdminBookDetail,
  AdminChapter,
  BookInput,
  ChapterInput,
  OrderItem,
  BookDraftInput,
  ChapterRevision,
  ChapterRevisionPage,
} from './types'
export class AdminContentError extends Error {
  status: number
  fields: Record<string, string>
  constructor(
    status: number,
    message: string,
    fields: Record<string, string> = {},
  ) {
    super(message)
    this.status = status
    this.fields = fields
  }
}
async function request<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/v1/admin/books${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers:
        body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
        : AbortSignal.timeout(15_000),
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new AdminContentError(
      0,
      'Cannot reach the server. Your draft is still here. Try again when connected.',
    )
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new AdminContentError(
      response.status,
      response.status === 409
        ? 'This content changed or the slug is already in use. Your draft is kept. Reload the latest version before saving again, or choose another slug.'
        : response.status === 422
          ? 'Please check the fields below.'
          : response.status === 401
            ? 'Your session has expired. Check your session to sign in again.'
            : response.status === 403
              ? 'An active admin account is required.'
              : response.status === 404
                ? 'This book or chapter no longer exists.'
                : 'The change could not be saved. Your draft is still here. Please try again.',
      payload?.error?.fields ?? {},
    )
  }
  return response.status === 204
    ? (undefined as T)
    : (response.json() as Promise<T>)
}
const path = (slug: string) => `/${encodeURIComponent(slug)}`
const chapterPath = (book: string, chapter: string) =>
  `${path(book)}/chapters/${encodeURIComponent(chapter)}`
export const adminContent = {
  revisions: (book: string, chapter: string, offset = 0, signal?: AbortSignal) =>
    request<ChapterRevisionPage>(`${chapterPath(book, chapter)}/revisions?offset=${offset}`, 'GET', undefined, signal),
  revision: (book: string, chapter: string, revision: string, signal?: AbortSignal) =>
    request<ChapterRevision>(`${chapterPath(book, chapter)}/revisions/${encodeURIComponent(revision)}`, 'GET', undefined, signal),
  restoreRevision: (book: string, chapter: string, revision: string, updatedAt: string) =>
    request<AdminChapter>(`${chapterPath(book, chapter)}/revisions/${encodeURIComponent(revision)}/restore`, 'POST', { updatedAt }),
  publishBook: (slug: string, updatedAt: string) =>
    request<AdminBookDetail>(`${path(slug)}/publish`, 'POST', { updatedAt }),
  unpublishBook: (slug: string, updatedAt: string) =>
    request<AdminBookDetail>(`${path(slug)}/unpublish`, 'POST', { updatedAt }),
  publishChapter: (book: string, chapter: string, updatedAt: string) =>
    request<AdminChapter>(`${chapterPath(book, chapter)}/publish`, 'POST', {
      updatedAt,
    }),
  unpublishChapter: (book: string, chapter: string, updatedAt: string) =>
    request<AdminChapter>(`${chapterPath(book, chapter)}/unpublish`, 'POST', {
      updatedAt,
    }),
  books: (signal?: AbortSignal) =>
    request<AdminBook[]>('', 'GET', undefined, signal),
  book: (slug: string, signal?: AbortSignal) =>
    request<AdminBookDetail>(path(slug), 'GET', undefined, signal),
  chapter: (book: string, chapter: string, signal?: AbortSignal) =>
    request<AdminChapter>(chapterPath(book, chapter), 'GET', undefined, signal),
  createBook: (input: BookInput) => request<AdminBookDetail>('', 'POST', input),
  updateBook: (
    slug: string,
    input: Partial<BookDraftInput> & { updatedAt: string },
  ) => request<AdminBookDetail>(path(slug), 'PATCH', input),
  deleteBook: (slug: string, updatedAt: string) =>
    request<void>(`${path(slug)}?confirm=true`, 'DELETE', { updatedAt }),
  createChapter: (book: string, input: ChapterInput & { updatedAt: string }) =>
    request<AdminChapter>(`${path(book)}/chapters`, 'POST', input),
  updateChapter: (
    book: string,
    chapter: string,
    input: Partial<ChapterInput> & { updatedAt: string },
  ) => request<AdminChapter>(chapterPath(book, chapter), 'PATCH', input),
  deleteChapter: (book: string, chapter: string, updatedAt: string) =>
    request<void>(`${chapterPath(book, chapter)}?confirm=true`, 'DELETE', {
      updatedAt,
    }),
  reorderBooks: (items: OrderItem[]) =>
    request<AdminBook[]>('/reorder', 'PUT', { items }),
  reorderChapters: (book: string, updatedAt: string, items: OrderItem[]) =>
    request<AdminBookDetail>(`${path(book)}/chapters/reorder`, 'PUT', {
      updatedAt,
      items,
    }),
}

export function fieldsFor(error: Error | null): Record<string, string> {
  return error instanceof AdminContentError ? error.fields : {}
}
