import type { Book } from '@/components/ui/cue-3d-book-carousel-reading-mode'

/** HTTP DTOs are separate from the carousel's existing visual props. */
export interface BookResponse {
  slug: string; title: string; subtitle?: string; eyebrow?: string
  coverColor: string; coverTextColor: string; coverImageUrl?: string
  spineWidth: number; height: number; tilt: number; chapterCount: number; writtenCount: number
}
export interface Chapter { slug: string; title: string; written: boolean }
export interface BookDetailResponse extends BookResponse { chapters: Chapter[] }
export interface ChapterResponse { slug: string; title: string; tags: string[]; level?: string; bodyMd: string; updatedAt: string }
export interface ShelfBook extends Book { slug: string; chapterCount: number; writtenCount: number }
export interface ReaderBook extends ShelfBook { chapters: Chapter[] }
export interface Note { slug: string; title: string; tags: string[]; level?: string; updated?: string; body: string }
