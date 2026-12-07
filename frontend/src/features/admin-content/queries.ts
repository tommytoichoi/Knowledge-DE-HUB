import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/auth/auth-context'
import { adminContent } from './api'
import type { AdminBook, AdminBookDetail, AdminChapterSummary } from './types'
function useScope() {
  const { user } = useAuth()
  return {
    key: ['admin-content', user?.id, user?.role] as const,
    enabled: user?.role === 'admin',
  }
}
export function useAdminBooks() {
  const s = useScope()
  return useQuery({
    queryKey: [...s.key, 'books'],
    queryFn: ({ signal }) => adminContent.books(signal),
    enabled: s.enabled,
    retry: false,
  })
}
export function useAdminBook(slug: string) {
  const s = useScope()
  return useQuery({
    queryKey: [...s.key, 'book', slug],
    queryFn: ({ signal }) => adminContent.book(slug, signal),
    enabled: s.enabled,
    retry: false,
  })
}
export function useAdminChapter(book: string, chapter: string) {
  const s = useScope()
  return useQuery({
    queryKey: [...s.key, 'chapter', book, chapter],
    queryFn: ({ signal }) => adminContent.chapter(book, chapter, signal),
    enabled: s.enabled && Boolean(chapter),
    retry: false,
  })
}
export function useContentMutation<TInput, TOutput>(
  mutationFn: (input: TInput) => Promise<TOutput>,
) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin-content'] }),
        client.invalidateQueries({ queryKey: ['content'] }),
      ])
    },
  })
}
export function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const next = [...items],
    target = index + direction
  if (index < 0 || target < 0 || index >= next.length || target >= next.length)
    return next
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}
/** Only reorders are optimistic. Form saves keep the draft until the server confirms. */
export function useReorderBooks() {
  const s = useScope(),
    client = useQueryClient(),
    key = [...s.key, 'books']
  return useMutation({
    mutationFn: (items: AdminBook[]) =>
      adminContent.reorderBooks(
        items.map(({ slug, updatedAt }) => ({ slug, updatedAt })),
      ),
    onMutate: async (items) => {
      await client.cancelQueries({ queryKey: key })
      const previous = client.getQueryData<AdminBook[]>(key)
      client.setQueryData(key, items)
      return { previous }
    },
    onError: (_error, _items, context) => {
      if (context?.previous) client.setQueryData(key, context.previous)
    },
    onSuccess: (books) => {
      client.setQueryData(key, books)
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['admin-content'] }),
  })
}
export function useReorderChapters(book: AdminBookDetail) {
  const s = useScope(),
    client = useQueryClient(),
    key = [...s.key, 'book', book.slug]
  return useMutation({
    mutationFn: (items: AdminChapterSummary[]) =>
      adminContent.reorderChapters(
        book.slug,
        book.updatedAt,
        items.map(({ slug, updatedAt }) => ({ slug, updatedAt })),
      ),
    onMutate: async (items) => {
      await client.cancelQueries({ queryKey: key })
      const previous = client.getQueryData<AdminBookDetail>(key)
      client.setQueryData(key, { ...book, chapters: items })
      return { previous }
    },
    onError: (_error, _items, context) => {
      if (context?.previous) client.setQueryData(key, context.previous)
    },
    onSuccess: (result) => {
      client.setQueryData(key, result)
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['admin-content'] }),
  })
}
