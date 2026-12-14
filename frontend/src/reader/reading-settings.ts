import { useCallback, useSyncExternalStore } from 'react'

/**
 * Reading settings (RDR-05).
 *
 * One small store shared by every component through `useReadingSettings()`.
 * Persistence goes through `settingsStorage` (localStorage), so a change applies and is
 * kept at once, signed in or not. For a signed-in learner `features/settings` also keeps
 * the account in step through `PUT /api/v1/me/settings`: it listens with
 * `subscribeReadingSettings` and applies the account's set with `applyReadingSettings`.
 */

export type ReaderTheme = 'day' | 'sepia' | 'night' | 'focus'
export type ReaderFont = 'serif' | 'sans' | 'mono'
export type ReaderMargins = 'narrow' | 'normal' | 'wide'
export type ReaderLayout = 'pages' | 'scroll'

export interface ReadingSettings {
  theme: ReaderTheme
  font: ReaderFont
  /** Body text size in px. */
  fontSize: number
  /** Unitless line height. */
  lineHeight: number
  margins: ReaderMargins
  layout: ReaderLayout
}

export const FONT_SIZE = { min: 14, max: 24, step: 1 } as const
export const LINE_HEIGHT = { min: 1.4, max: 2, step: 0.05 } as const

export const THEMES: { value: ReaderTheme; label: string; dark: boolean }[] = [
  { value: 'day', label: 'Day', dark: false },
  { value: 'sepia', label: 'Sepia', dark: false },
  { value: 'night', label: 'Night', dark: true },
  { value: 'focus', label: 'Focus', dark: true },
]

export const isDarkTheme = (t: ReaderTheme) => t === 'night' || t === 'focus'

/** CSS font stacks for the body text. Headings keep the display serif. */
export const FONT_STACK: Record<ReaderFont, string> = {
  serif: "'Iowan Old Style', 'Palatino Linotype', Palatino, Charter, Georgia, ui-serif, serif",
  sans: "'Inter Variable', ui-sans-serif, system-ui, sans-serif",
  mono: "'JetBrains Mono Variable', ui-monospace, monospace",
}

/** Horizontal page padding (px) for each margin choice. */
export const MARGIN_PX: Record<ReaderMargins, number> = { narrow: 26, normal: 44, wide: 64 }

function defaultSettings(): ReadingSettings {
  // First visit: follow the app's light/dark choice.
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  return { theme: dark ? 'night' : 'day', font: 'serif', fontSize: 18, lineHeight: 1.7, margins: 'normal', layout: 'pages' }
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  options.includes(v as T) ? (v as T) : fallback

/** Accept anything (old versions, hand-edited storage, API payloads) and return valid settings. */
export function sanitizeSettings(raw: unknown): ReadingSettings {
  const d = defaultSettings()
  if (!raw || typeof raw !== 'object') return d
  const r = raw as Record<string, unknown>
  const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
  return {
    theme: oneOf(r.theme, ['day', 'sepia', 'night', 'focus'], d.theme),
    font: oneOf(r.font, ['serif', 'sans', 'mono'], d.font),
    fontSize: clamp(Math.round(num(r.fontSize, d.fontSize)), FONT_SIZE.min, FONT_SIZE.max),
    lineHeight: clamp(Math.round(num(r.lineHeight, d.lineHeight) * 100) / 100, LINE_HEIGHT.min, LINE_HEIGHT.max),
    margins: oneOf(r.margins, ['narrow', 'normal', 'wide'], d.margins),
    layout: oneOf(r.layout, ['pages', 'scroll'], d.layout),
  }
}

/** Persistence seam: swap or extend this adapter for backend sync. */
export interface SettingsStorage {
  load(): ReadingSettings | null
  save(settings: ReadingSettings): void
}

const STORAGE_KEY = 'dehub.reader.settings'

export const settingsStorage: SettingsStorage = {
  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      return raw ? sanitizeSettings(JSON.parse(raw)) : null
    } catch {
      return null // storage blocked or corrupt JSON: fall back to defaults
    }
  },
  save(settings) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch {
      /* storage unavailable (private mode / quota): settings still apply for this visit */
    }
  },
}

// ── Store ──────────────────────────────────────────────────────────────
let current: ReadingSettings | null = null
const listeners = new Set<() => void>()

function getSnapshot(): ReadingSettings {
  if (!current) current = settingsStorage.load() ?? defaultSettings()
  return current
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function setReadingSettings(patch: Partial<ReadingSettings>) {
  current = sanitizeSettings({ ...getSnapshot(), ...patch })
  settingsStorage.save(current)
  listeners.forEach((l) => l())
}

export function resetReadingSettings() {
  const { layout, theme } = getSnapshot()
  current = { ...defaultSettings(), layout, theme }
  settingsStorage.save(current)
  listeners.forEach((l) => l())
}

/** The settings in use right now, outside React. */
export const getReadingSettings = (): ReadingSettings => getSnapshot()

/** Called after every change. Returns the function that stops listening. */
export function subscribeReadingSettings(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** This browser holds settings the reader chose, not just the defaults. */
export const hasStoredReadingSettings = (): boolean => settingsStorage.load() !== null

/** Replace the whole set, e.g. with the one saved on the learner's account. */
export function applyReadingSettings(settings: ReadingSettings) {
  current = sanitizeSettings(settings)
  settingsStorage.save(current)
  listeners.forEach((l) => l())
}

/** Current settings + an updater. Changes apply instantly and are saved immediately. */
export function useReadingSettings() {
  const settings = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const update = useCallback((patch: Partial<ReadingSettings>) => setReadingSettings(patch), [])
  return [settings, update] as const
}
