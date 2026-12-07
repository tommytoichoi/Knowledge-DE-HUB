import type { BookResponse } from '@/features/content/types'
export type PublicationStatus = 'draft' | 'published'
export interface Version {
  updatedAt: string
}
export interface AdminBook extends BookResponse, Version {
  id: string
  position: number
  status: PublicationStatus
}
export interface AdminChapterSummary extends Version {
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
export interface AdminChapter extends Version {
  id: string
  slug: string
  title: string
  position: number
  status: PublicationStatus
  level?: string
  tags: string[]
  bodyMd: string
}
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
