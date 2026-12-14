import type { Viewer } from './types'

/*
 * What the ribbon is and what activating it does (RDR-03). Pure: no DOM.
 *
 *   viewer    bookmark     passage on screen   can mark here   →  kind          activating the ribbon
 *   guest     —            —                   —                  sign-in       "Sign in to keep your place"
 *   learner   loading      —                   —                  loading       nothing yet
 *   learner   none         —                   yes                place         places it here
 *   learner   none         —                   no (unwritten)     unavailable   says why
 *   learner   set          yes                 —                  here          offers to remove it
 *   learner   set          no                  yes                elsewhere     goes there (+ "move here")
 *   learner   set          no                  no (unwritten)     elsewhere     goes there (no "move here")
 */

export type RibbonKind = 'sign-in' | 'loading' | 'place' | 'unavailable' | 'here' | 'elsewhere'

export interface RibbonState {
  kind: RibbonKind
  /** Accessible name of the ribbon button: it says what activating it will do. */
  label: string
  /** `elsewhere` only: name of the small control that moves the bookmark here, or null. */
  moveLabel: string | null
}

export interface RibbonInput {
  viewer: Viewer
  /** The learner's bookmark is known (always true for a guest). */
  ready: boolean
  bookmark: { chapterTitle: string } | null
  /** The bookmarked passage is in front of the reader. */
  onScreen: boolean
  /** The passage in front of the reader can be marked: an unwritten chapter cannot. */
  canMarkHere: boolean
  /** Pages mode marks a page, Scroll mode the passage at the top of the screen. */
  layout: 'pages' | 'scroll'
}

export function ribbonState({ viewer, ready, bookmark, onScreen, canMarkHere, layout }: RibbonInput): RibbonState {
  const here = layout === 'pages' ? 'on this page' : 'here'
  if (viewer === 'guest') return { kind: 'sign-in', label: 'Bookmark: sign in to keep your place', moveLabel: null }
  if (!ready) return { kind: 'loading', label: 'Bookmark: loading', moveLabel: null }
  if (!bookmark) {
    return canMarkHere
      ? { kind: 'place', label: `Place bookmark ${here}`, moveLabel: null }
      : { kind: 'unavailable', label: 'Bookmark: this chapter is not written yet', moveLabel: null }
  }
  if (onScreen) return { kind: 'here', label: 'Remove bookmark', moveLabel: null }
  return {
    kind: 'elsewhere',
    label: `Go to bookmark: ${bookmark.chapterTitle}`,
    moveLabel: canMarkHere ? `Move bookmark ${layout === 'pages' ? 'to this page' : 'here'}` : null,
  }
}

/** The ribbon opens a small panel instead of acting at once. */
export const opensPanel = (kind: RibbonKind) => kind === 'sign-in' || kind === 'unavailable' || kind === 'here'

/** The ribbon is the pale, unplaced one. */
export const isUnplaced = (kind: RibbonKind) => kind !== 'here' && kind !== 'elsewhere'
