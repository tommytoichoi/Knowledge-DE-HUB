/** Body of GET /api/v1/admin/insights (ANA-03). Days are "2026-12-31" in `timeZone`. */
export interface Insights {
  from: string
  to: string
  timeZone: string
  /** When the numbers were last copied from the application database. */
  syncedAt: string
  /** false: rows were deleted after they were counted; a full sync fixes it. */
  inSync: boolean
  summary: InsightsSummary
  daily: InsightsDay[]
  topBooks: InsightsBook[]
  topReaders: InsightsReader[]
  plans: InsightsPlan[]
}

export interface InsightsSummary {
  activeReaders: number
  guestVisitors: number
  secondsRead: number
  chaptersCompleted: number
  newSignups: number
}

export interface InsightsDay {
  date: string
  activeReaders: number
  secondsRead: number
  chaptersCompleted: number
  newSignups: number
}

export interface InsightsBook {
  bookId: string
  slug: string
  title: string
  secondsRead: number
  readers: number
  chaptersCompleted: number
}

export interface InsightsReader {
  userId: string
  name: string
  secondsRead: number
  chaptersCompleted: number
}

export interface InsightsPlan {
  planCode: string
  users: number
}

/** A range of days, both included. An empty period means "the server's default" (last 30 days). */
export interface Period {
  from?: string
  to?: string
}

export type SyncMode = 'incremental' | 'full'
