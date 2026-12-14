import { useEffect, useMemo, useRef, useState } from 'react'
import CodeMirror, { EditorView } from '@uiw/react-codemirror'
import { markdown } from '@codemirror/lang-markdown'
import { Bold, Code, Heading2, Italic, List, Table, Link, Image, X } from 'lucide-react'
import { pageHighlightField, setPageHighlight, type PageHighlight } from './editor-page-highlight'
import { Dialog } from 'radix-ui'
import { action, control, primaryAction } from '../components'
import { formatMarkdownLines } from './markdown-format'
import { markdownLink } from './markdown-link'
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
  pageHighlight,
}: {
  value: string
  onChange: (value: string) => void
  disabled: boolean
  error?: string
  id: string
  pageHighlight: PageHighlight | null
}) {
  const view = useRef<EditorView | null>(null)
  const [linkMode, setLinkMode] = useState<'link' | 'image' | null>(null)
  const [linkText, setLinkText] = useState(''), [linkUrl, setLinkUrl] = useState(''), [linkError, setLinkError] = useState('')
  const insertion = useRef({ from: 0, to: 0 })
  function openLink(mode: 'link' | 'image') {
    const editor = view.current
    if (!editor) return
    const { from, to } = editor.state.selection.main
    insertion.current = { from, to }
    setLinkText(editor.state.sliceDoc(from, to))
    setLinkUrl(''); setLinkError(''); setLinkMode(mode)
  }
  function closeLink() { setLinkMode(null); requestAnimationFrame(() => view.current?.focus()) }
  function insertLink() {
    try {
      const text = markdownLink(linkText, linkUrl, linkMode === 'image'), editor = view.current
      if (!editor) return
      const { from, to } = insertion.current
      editor.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } })
      closeLink()
    } catch (error) { setLinkError((error as Error).message) }
  }
  const extensions = useMemo(
    () => [
      markdown(),
      pageHighlightField,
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
        '.cm-preview-page-text': {
          backgroundColor: 'color-mix(in srgb, var(--primary) 23%, transparent)',
          boxShadow: '0 1px 0 color-mix(in srgb, var(--primary) 65%, transparent)',
          borderRadius: '2px',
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
  const previousPage = useRef<string | undefined>(undefined)
  useEffect(() => {
    const editor = view.current
    if (!editor) return
    const first = pageHighlight?.ranges[0]
    const changedPage = pageHighlight?.label !== previousPage.current
    if (pageHighlight) previousPage.current = pageHighlight.label
    editor.dispatch({
      effects: [
        setPageHighlight.of(pageHighlight?.ranges ?? []),
        ...(changedPage && first && !editor.hasFocus
          ? [EditorView.scrollIntoView(Math.min(first.from, editor.state.doc.length), { y: 'start', yMargin: 30 })]
          : []),
      ],
    })
  }, [pageHighlight])
  function insert(before: string, after: string, label: string) {
    const editor = view.current
    if (!editor) return
    const selection = editor.state.selection.main
    if (label === 'Heading' || label === 'List') {
      const change = formatMarkdownLines(editor.state.doc.toString(), selection.from, selection.to, label === 'Heading' ? '## ' : '- ')
      editor.dispatch({ changes: { from: change.from, to: change.to, insert: change.insert }, selection: { anchor: change.anchor, head: change.head } })
      editor.focus()
      return
    }
    let selected = editor.state.sliceDoc(selection.from, selection.to) || 'text'
    if (label === 'Table') selected = selected.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
    if (label === 'Code block' || label === 'Table') {
      const doc = editor.state.doc.toString()
      const preceding = doc.slice(0, selection.from), following = doc.slice(selection.to)
      const padBefore = preceding && !preceding.endsWith('\n\n') ? preceding.endsWith('\n') ? '\n' : '\n\n' : ''
      const padAfter = following && !following.startsWith('\n\n') ? following.startsWith('\n') ? '\n' : '\n\n' : ''
      before = padBefore + before.replace(/^\n+/, '')
      after = after.replace(/\n+$/, '') + padAfter
    }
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
            onClick={() => insert(before, after, label)}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
          </button>
        ))}
        <button type="button" className={`${action} h-10 min-h-10 w-10 px-0!`} aria-label="Insert link" disabled={disabled} onClick={() => openLink('link')}><Link className="size-4" aria-hidden="true" /></button>
        <button type="button" className={`${action} h-10 min-h-10 w-10 px-0!`} aria-label="Insert image URL" disabled={disabled} onClick={() => openLink('image')}><Image className="size-4" aria-hidden="true" /></button>
      </div>
      <p role="status" className="border-b px-4 py-2 text-xs text-muted-foreground">
        {pageHighlight ? `${pageHighlight.label} · highlighted below` : 'Turn a preview page to locate its Markdown'}
      </p>
      <Dialog.Root open={linkMode !== null} onOpenChange={open => { if (!open) closeLink() }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(460px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-2xl border bg-background p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <Dialog.Title className="font-display text-2xl">{linkMode === 'image' ? 'Insert image URL' : 'Insert link'}</Dialog.Title>
              <button type="button" className={action} aria-label="Close insertion" onClick={closeLink}><X className="size-4" aria-hidden="true" /></button>
            </div>
            <Dialog.Description className="text-sm text-muted-foreground">{linkMode === 'image' ? 'Use an existing image URL. File uploads will be available later.' : 'Link text and destination appear in your draft preview.'}</Dialog.Description>
            <form className="space-y-4" onSubmit={event => { event.preventDefault(); event.stopPropagation(); insertLink() }}>
              <label className="block space-y-2 text-sm"><span>{linkMode === 'image' ? 'Image description' : 'Link text'}</span><input className={control} value={linkText} onChange={event => setLinkText(event.target.value)} required /></label>
              <label className="block space-y-2 text-sm"><span>URL</span><input className={control} value={linkUrl} onChange={event => setLinkUrl(event.target.value)} placeholder="https://… or /…" required aria-invalid={!!linkError} aria-describedby={linkError ? `${id}-link-error` : undefined} /></label>
              {linkError && <p id={`${id}-link-error`} role="alert" className="text-sm text-destructive">{linkError}</p>}
              <div className="flex justify-end gap-2"><button type="button" className={action} onClick={closeLink}>Cancel</button><button type="submit" className={primaryAction}>Insert</button></div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <CodeMirror
        height="min(65dvh, 640px)"
        minHeight="360px"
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
          editor.dispatch({ effects: setPageHighlight.of(pageHighlight?.ranges ?? []) })
        }}
        onChange={onChange}
      />
    </div>
  )
}
