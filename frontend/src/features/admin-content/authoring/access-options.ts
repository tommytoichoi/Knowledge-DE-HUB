import type { ChapterAccessLevel } from '../types'

export const ACCESS_OPTIONS: { value: ChapterAccessLevel; label: string; description: string }[] = [
  { value: 'preview', label: 'Preview — open to everyone', description: 'Guests and signed-in readers can read the whole chapter.' },
  { value: 'member', label: 'Member — sign-in required', description: 'Signed-in readers can read the whole chapter. Guests may see the book’s preview portion.' },
  { value: 'plan', label: 'Plan — eligible plan required', description: 'Only readers whose current plan grants access can read this chapter.' },
]

export const accessLabel = (value: ChapterAccessLevel) =>
  ACCESS_OPTIONS.find(option => option.value === value)?.label ?? value
