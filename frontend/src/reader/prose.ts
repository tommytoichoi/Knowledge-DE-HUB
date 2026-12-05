import { cn } from '@/lib/utils'

/**
 * Typography for reader text. Font family, size and line height come from CSS variables
 * set by the reading settings (see `.reader-prose` in index.css), so the hidden measuring
 * column, the pages and the scroll view always use exactly the same layout.
 */
export const READER_PROSE = cn(
  'reader-prose prose max-w-none',
  'prose-headings:font-display prose-headings:font-medium prose-headings:tracking-tight',
  'prose-h2:mt-[1.6em] prose-h2:mb-[0.6em] prose-h2:text-[1.65em] prose-h3:text-[1.3em]',
  'prose-a:no-underline hover:prose-a:underline',
  'prose-code:rounded-md prose-code:bg-muted prose-code:px-1.5 prose-code:py-0.5 prose-code:font-mono prose-code:text-[0.82em] prose-code:font-normal prose-code:before:content-none prose-code:after:content-none',
  'prose-pre:rounded-xl prose-pre:border prose-pre:border-white/5 prose-pre:text-[0.78em] prose-pre:leading-[1.6] [&_pre_code]:bg-transparent [&_pre_code]:p-0',
  'prose-table:text-[0.82em] prose-table:leading-snug',
  'prose-blockquote:font-normal prose-blockquote:not-italic',
)

export const pad2 = (n: number) => String(n).padStart(2, '0')
