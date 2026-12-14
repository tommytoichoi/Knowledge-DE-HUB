import { useCallback } from 'react'
import { useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useAuth } from '@/auth/auth-context'
import { getBook, getBooks, getChapter, lockedChapterNote } from './api'
import type { Note, ReaderBook } from './types'

function useScope() {
  const { user, initializing, sessionError } = useAuth()
  return { key: ['content', user?.id, user?.role] as const, enabled: !initializing && !sessionError && user?.role !== 'admin' }
}
export function useBooks() {
  const scope = useScope()
  return useQuery({ queryKey: [...scope.key, 'books'], queryFn: ({ signal }) => getBooks(signal), enabled: scope.enabled })
}
export function useBook(slug: string, enabled = true) {
  const scope = useScope()
  return useQuery({ queryKey: [...scope.key, 'book', slug], queryFn: ({ signal }) => getBook(slug, signal), enabled: scope.enabled && enabled })
}
export function useChapter(book: string, chapter: string, enabled = true) {
  const scope = useScope()
  return useQuery({ queryKey: [...scope.key, 'chapter', book, chapter], queryFn: ({ signal }) => getChapter(book, chapter, signal), enabled: scope.enabled && enabled })
}
function combineChapters(results: UseQueryResult<Note, Error>[], book: ReaderBook) {
  return {
    notes: { ...Object.fromEntries(results.flatMap((r) => r.data ? [[r.data.slug, r.data]] : [])), ...Object.fromEntries(book.chapters.filter(c => c.access?.locked && !c.access.preview).map(c => [c.slug, lockedChapterNote(book.slug, c)])) } as Record<string, Note>,
    pending: results.some((r) => r.isPending),
    error: results.find((r) => r.error)?.error,
    retry: () => { for (const result of results) void result.refetch() },
  }
}
/** Page mode lays out the entire book; scroll mode fetches only the selected chapter. */
export function useBookChapters(book: ReaderBook) {
  const scope = useScope()
  const combine = useCallback((results: UseQueryResult<Note, Error>[]) => combineChapters(results, book), [book])
  return useQueries({ queries: book.chapters.filter((c) => c.written && (!c.access?.locked || c.access.preview)).map((c) => ({
    queryKey: [...scope.key, 'chapter', book.slug, c.slug],
    queryFn: ({ signal }: { signal: AbortSignal }) => getChapter(book.slug, c.slug, signal),
    enabled: scope.enabled,
  })), combine })
}
