import type { Book } from '@/components/ui/cue-3d-book-carousel-reading-mode'

export type AccessLevel = 'preview' | 'member' | 'plan'
export interface ReadingAccess {
  locked: boolean
  reason?: 'sign_in' | 'upgrade'
  plan?: string
  /** Some body content is available, followed by an access gate. */
  preview?: boolean
}

/** HTTP DTOs are separate from the carousel's existing visual props. */
export interface BookResponse {
  slug: string; title: string; subtitle?: string; eyebrow?: string; previewRatio?: number
  coverColor: string; coverTextColor: string; coverImageUrl?: string
  spineWidth: number; height: number; tilt: number; chapterCount: number; writtenCount: number
}
export interface Chapter { slug: string; title: string; written: boolean; accessLevel?: AccessLevel; access?: ReadingAccess }
export interface BookDetailResponse extends BookResponse { chapters: Chapter[] }
export interface ChapterResponse { slug: string; title: string; tags: string[]; level?: string; bodyMd: string; updatedAt: string; accessLevel?: AccessLevel; access?: ReadingAccess }
export interface ShelfBook extends Book { slug: string; chapterCount: number; writtenCount: number }
export interface ReaderBook extends ShelfBook { chapters: Chapter[] }
export interface Note { slug: string; title: string; tags: string[]; level?: string; updated?: string; body: string; access?: ReadingAccess; readingPath?: string }
