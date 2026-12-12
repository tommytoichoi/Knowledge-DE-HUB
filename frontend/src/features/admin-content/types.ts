import type { BookResponse } from '@/features/content/types'
export type PublicationStatus = 'draft' | 'published'
export interface Version {
  updatedAt: string
}
export interface Publication {
  publishedAt?: string
  hasUnpublishedChanges: boolean
}
export interface AdminBook extends BookResponse, Version, Publication {
  id: string
  position: number
  status: PublicationStatus
}
export interface AdminChapterSummary extends Version, Publication {
  id: string
  slug: string
  title: string
  position: number
  status: PublicationStatus
  written: boolean
}
export interface AdminBookDetail extends AdminBook {
  chapters: AdminChapterSummary[]
}
export interface AdminChapter extends Version, Publication {
  id: string
  slug: string
  title: string
  position: number
  status: PublicationStatus
  level?: string
  tags: string[]
  bodyMd: string
}
export interface CoverInput {
  coverColor: string
  coverTextColor: string
  coverImageUrl: string | null
  spineWidth: number
  height: number
  tilt: number
}
export interface BookDraftInput extends BookInput, CoverInput {}
export interface BookInput {
  slug: string
  title: string
  subtitle: string | null
  eyebrow: string | null
}
export interface ChapterInput {
  slug: string
  title: string
  level: string | null
  tags: string[]
  bodyMd: string
}
export interface OrderItem extends Version {
  slug: string
}

export interface ChapterRevisionSummary {
  id: string
  title: string
  authorName: string | null
  kind: 'published' | 'restored' | 'baseline' | 'imported'
  createdAt: string
}
export interface ChapterRevision extends ChapterRevisionSummary {
  level: string | null
  tags: string[]
  bodyMd: string
}
export interface ChapterRevisionPage {
  items: ChapterRevisionSummary[]
  nextOffset: number | null
}
