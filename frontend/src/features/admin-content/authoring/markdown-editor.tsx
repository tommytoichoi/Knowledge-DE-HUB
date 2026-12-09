import { useMemo, useRef } from 'react'
import CodeMirror, { EditorView } from '@uiw/react-codemirror'
import { markdown } from '@codemirror/lang-markdown'
import { Bold, Code, Heading2, Italic, List, Table } from 'lucide-react'
import { action } from '../components'
const tools = [
  { label: 'Heading', Icon: Heading2, before: '## ', after: '' },
  { label: 'Bold', Icon: Bold, before: '**', after: '**' },
  { label: 'Italic', Icon: Italic, before: '*', after: '*' },
  { label: 'Code block', Icon: Code, before: '\n```sql\n', after: '\n```\n' },
  { label: 'List', Icon: List, before: '- ', after: '' },
  {
    label: 'Table',
    Icon: Table,
    before: '\n| Column | Value |\n| --- | --- |\n| ',
    after: ' | |\n',
  },
]
export function MarkdownEditor({
  value,
  onChange,
  disabled,
  error,
  id,
}: {
  value: string
  onChange: (value: string) => void
  disabled: boolean
  error?: string
  id: string
}) {
  const view = useRef<EditorView | null>(null)
  const extensions = useMemo(
    () => [
      markdown(),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({
        'aria-label': 'Chapter content (Markdown)',
        id,
        'aria-invalid': String(Boolean(error)),
        'aria-describedby': error ? `${id}-error` : '',
      }),
      EditorView.theme({
        '&': {
          backgroundColor: 'transparent',
          color: 'var(--foreground)',
          fontSize: '14px',
        },
        '.cm-content': {
          fontFamily: 'var(--font-mono)',
          padding: '18px 0',
          minHeight: '380px',
          lineHeight: '1.75',
        },
        '.cm-line': { padding: '0 18px' },
        '.cm-gutters': {
          backgroundColor: 'transparent',
          color: 'var(--muted-foreground)',
          border: 'none',
        },
        '&.cm-focused': { outline: 'none' },
        '.cm-cursor': { borderLeftColor: 'var(--foreground)' },
        '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
          backgroundColor: 'color-mix(in srgb,var(--primary) 20%,transparent)',
        },
        '.cm-activeLine': {
          backgroundColor: 'color-mix(in srgb,var(--muted) 45%,transparent)',
        },
        '.cm-activeLineGutter': { backgroundColor: 'transparent' },
        '.cm-tooltip': {
          backgroundColor: 'var(--card)',
          color: 'var(--foreground)',
          border: '1px solid var(--border)',
        },
      }),
    ],
    [id, error],
  )
  function insert(before: string, after: string) {
    const editor = view.current
    if (!editor) return
    const selection = editor.state.selection.main
    const selected =
      editor.state.sliceDoc(selection.from, selection.to) || 'text'
    editor.dispatch({
      changes: {
        from: selection.from,
        to: selection.to,
        insert: before + selected + after,
      },
      selection: {
        anchor: selection.from + before.length,
        head: selection.from + before.length + selected.length,
      },
    })
    editor.focus()
  }
  return (
    <div className="overflow-hidden rounded-2xl border bg-background focus-within:ring-2 focus-within:ring-ring/50">
      <div
        role="toolbar"
        aria-label="Markdown formatting"
        className="flex flex-wrap gap-1 border-b bg-muted/30 p-2"
      >
        {tools.map(({ label, Icon, before, after }) => (
          <button
            key={label}
            type="button"
            aria-label={label}
            className={`${action} h-10 min-h-10 w-10 px-0!`}
            disabled={disabled}
            onClick={() => insert(before, after)}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
          </button>
        ))}
      </div>
      <CodeMirror
        value={value}
        extensions={extensions}
        theme="none"
        editable={!disabled}
        indentWithTab={false}
        basicSetup={{
          lineNumbers: true,
          foldGutter: false,
          highlightActiveLine: true,
          autocompletion: false,
        }}
        onCreateEditor={(editor) => {
          view.current = editor
        }}
        onChange={onChange}
      />
    </div>
  )
}
