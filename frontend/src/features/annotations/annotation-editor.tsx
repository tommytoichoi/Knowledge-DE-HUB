import { useId, useState, type KeyboardEvent, type Ref } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { charCount } from './annotation-items'
import { HIGHLIGHT_COLORS, NOTE_MAX, type Annotation, type AnnotationPatch, type HighlightColor } from './types'
import { cn } from '@/lib/utils'

const COLOR_LABEL: Record<HighlightColor, string> = { yellow: 'Yellow', green: 'Green', blue: 'Blue', pink: 'Pink' }

/**
 * The four highlight colours as round buttons. `value`: the colour in use (shown pressed).
 * `verb`: what picking one does, for the accessible names ("Highlight yellow", "Yellow").
 */
export function ColorDots({ value, onPick, verb, className, firstRef }: {
  value?: HighlightColor
  onPick: (color: HighlightColor) => void
  verb?: string
  className?: string
  firstRef?: Ref<HTMLButtonElement>
}) {
  return (
    <div role="group" aria-label="Highlight colour" className={cn('flex items-center gap-1', className)}>
      {HIGHLIGHT_COLORS.map((color, i) => (
        <button
          key={color}
          ref={i === 0 ? firstRef : undefined}
          type="button"
          className="reader-hl-dot"
          data-color={color}
          aria-label={verb ? `${verb} ${COLOR_LABEL[color].toLowerCase()}` : COLOR_LABEL[color]}
          title={COLOR_LABEL[color]}
          aria-pressed={value === undefined ? undefined : value === color}
          onClick={() => onPick(color)}
        >
          {value === color && <Check className="size-3.5" aria-hidden="true" />}
        </button>
      ))}
    </div>
  )
}

const action =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none'

/**
 * Change one highlight: colour, note, delete. Used in the popover on the text and in the
 * notes panel. The colour applies at once; the note when it is saved (button or Ctrl+Enter).
 */
export function AnnotationEditor({ item, onChange, onDelete, onDone, focusNote = false }: {
  item: Annotation
  onChange: (patch: AnnotationPatch) => void
  onDelete: () => void
  /** Called after the note was saved (e.g. to close the popover). */
  onDone?: () => void
  /** Start with the cursor in the note field. */
  focusNote?: boolean
}) {
  const noteId = useId()
  const [draft, setDraft] = useState(item.note)
  const length = charCount(draft)
  const tooLong = length > NOTE_MAX
  const changed = draft.trim() !== item.note.trim()

  const save = () => {
    if (tooLong) return
    if (changed) onChange({ note: draft.trim() })
    onDone?.()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      save()
    }
  }

  return (
    <div className="space-y-3">
      <ColorDots value={item.color} onPick={(color) => { if (color !== item.color) onChange({ color }) }} />
      <div>
        <label htmlFor={noteId} className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Note</label>
        <textarea
          id={noteId}
          autoFocus={focusNote}
          rows={3}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Add a note to this highlight"
          aria-invalid={tooLong || undefined}
          aria-describedby={tooLong ? `${noteId}-limit` : undefined}
          className="mt-1.5 block max-h-40 min-h-[4.5rem] w-full resize-y rounded-xl border border-input bg-card px-3 py-2 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
        />
        {length > NOTE_MAX - 200 && (
          <p id={`${noteId}-limit`} className={cn('mt-1 text-right font-mono text-[11px]', tooLong ? 'text-destructive' : 'text-muted-foreground')}>
            {length} / {NOTE_MAX}
          </p>
        )}
      </div>
      <div className="flex items-center justify-between gap-2">
        <button type="button" className={cn(action, 'border bg-card hover:bg-accent hover:text-accent-foreground')} onClick={onDelete}>
          <Trash2 className="size-4" aria-hidden="true" /> Delete
        </button>
        <button type="button" className={cn(action, 'bg-primary text-primary-foreground hover:bg-primary/90')} disabled={tooLong} onClick={save}>
          {changed ? 'Save note' : 'Done'}
        </button>
      </div>
    </div>
  )
}
