import { Decoration, EditorView, StateEffect, StateField, type DecorationSet, type EditorState } from '@uiw/react-codemirror'
import type { SourceRange } from '@/reader/types'

export interface PageHighlight {
  ranges: SourceRange[]
  label: string
}

export const setPageHighlight = StateEffect.define<SourceRange[]>()

function decorations(state: EditorState, ranges: SourceRange[]): DecorationSet {
  const marks = []
  for (const range of ranges) {
    const from = Math.max(0, Math.min(state.doc.length, range.from))
    const to = Math.max(from, Math.min(state.doc.length, range.to))
    if (to > from) marks.push(Decoration.mark({ class: 'cm-preview-page-text' }).range(from, to))
  }
  return Decoration.set(marks, true)
}

/** A preview annotation, independent of the author's selection and undo history. */
export const pageHighlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    if (transaction.docChanged) value = Decoration.none
    for (const effect of transaction.effects) {
      if (effect.is(setPageHighlight)) value = decorations(transaction.state, effect.value)
    }
    return value
  },
  provide: field => EditorView.decorations.from(field),
})
