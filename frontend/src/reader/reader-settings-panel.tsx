import { Popover } from 'radix-ui'
import { ALargeSmall, Minus, Plus, RotateCcw } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import {
  FONT_SIZE,
  FONT_STACK,
  LINE_HEIGHT,
  resetReadingSettings,
  THEMES,
  useReadingSettings,
  type ReaderFont,
  type ReaderMargins,
  type ReaderTheme,
} from './reading-settings'
import { cn } from '@/lib/utils'

/** Preview colours of each theme's paper (fixed, so every swatch shows its own theme). */
const SWATCH: Record<ReaderTheme, { paper: string; ink: string; ring: string }> = {
  day: { paper: '#fcf9f2', ink: '#2b2420', ring: '#e2d8c7' },
  sepia: { paper: '#f4e9d2', ink: '#3a2c1e', ring: '#d9c6a0' },
  night: { paper: '#1f1a16', ink: '#ede6da', ring: '#3a3129' },
  focus: { paper: '#0b0908', ink: '#ede6da', ring: '#2e2620' },
}

const FONTS: { value: ReaderFont; label: string }[] = [
  { value: 'serif', label: 'Serif' },
  { value: 'sans', label: 'Sans' },
  { value: 'mono', label: 'Mono' },
]

const MARGINS: { value: ReaderMargins; label: string; bar: string }[] = [
  { value: 'narrow', label: 'Narrow', bar: 'mx-0.5' },
  { value: 'normal', label: 'Normal', bar: 'mx-1.5' },
  { value: 'wide', label: 'Wide', bar: 'mx-2.5' },
]

const optionClass =
  'rounded-xl border text-sm transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground'

const iconButton =
  'inline-flex size-9 items-center justify-center rounded-full border bg-card transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40'

function Section({ title, children, value }: { title: string; children: ReactNode; value?: string }) {
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between">
        <h3 className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">{title}</h3>
        {value && <span className="font-mono text-xs text-muted-foreground">{value}</span>}
      </div>
      {children}
    </section>
  )
}

/** "Aa" button in the reader header → reading settings (RDR-05). Changes apply live. */
export function ReaderSettingsButton({ className }: { className?: string }) {
  const [s, update] = useReadingSettings()
  const titleId = useId()

  return (
    <Popover.Root modal>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label="Reading settings"
          className={cn(
            'inline-flex h-10 items-center gap-2 rounded-full border bg-card/80 px-3 text-sm font-medium backdrop-blur transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-expanded:bg-accent aria-expanded:text-accent-foreground',
            className,
          )}
        >
          <ALargeSmall className="size-4" aria-hidden="true" />
          <span className="hidden md:inline">Display</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-labelledby={titleId}
          // Keep live adjustments open until Done/Escape. Modal mode also stops
          // the book's hover/drag handlers from reacting behind the settings.
          onInteractOutside={(event) => event.preventDefault()}
          className="z-50 max-h-[calc(100dvh-80px)] w-[340px] overflow-y-auto rounded-3xl border bg-popover p-5 text-popover-foreground shadow-[0_20px_50px_-12px_rgb(0_0_0/0.35)] outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 motion-reduce:animate-none"
        >
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h2 id={titleId} className="font-display text-2xl font-medium">Reading</h2>
              <button
                type="button"
                onClick={resetReadingSettings}
                className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" /> Reset
              </button>
            </div>

            <Section title="Theme">
              <div role="group" aria-label="Theme" className="grid grid-cols-4 gap-2">
                {THEMES.map((t) => {
                  const sw = SWATCH[t.value]
                  return (
                    <button
                      key={t.value}
                      type="button"
                      aria-pressed={s.theme === t.value}
                      onClick={() => update({ theme: t.value })}
                      className={cn(optionClass, 'flex flex-col items-center gap-1.5 p-2')}
                    >
                      <span
                        className="relative flex h-10 w-full items-center justify-center overflow-hidden rounded-lg border font-display text-lg"
                        style={{ background: sw.paper, color: sw.ink, borderColor: sw.ring }}
                        aria-hidden="true"
                      >
                        Aa
                        {t.value === 'focus' && (
                          <span className="absolute inset-y-1 left-1/2 w-5 -translate-x-1/2 rounded-sm bg-white/10" />
                        )}
                      </span>
                      <span className="text-xs">{t.label}</span>
                    </button>
                  )
                })}
              </div>
            </Section>

            <Section title="Font">
              <div role="group" aria-label="Font" className="grid grid-cols-3 gap-2">
                {FONTS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    aria-pressed={s.font === f.value}
                    onClick={() => update({ font: f.value })}
                    className={cn(optionClass, 'flex flex-col items-center gap-0.5 px-2 py-2')}
                  >
                    <span className="text-lg leading-tight" style={{ fontFamily: FONT_STACK[f.value] }} aria-hidden="true">
                      Ag
                    </span>
                    <span className="text-xs">{f.label}</span>
                  </button>
                ))}
              </div>
            </Section>

            <Section title="Text size" value={`${s.fontSize}px`}>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  className={iconButton}
                  aria-label="Smaller text"
                  disabled={s.fontSize <= FONT_SIZE.min}
                  onClick={() => update({ fontSize: s.fontSize - FONT_SIZE.step })}
                >
                  <Minus className="size-4" aria-hidden="true" />
                </button>
                <input
                  type="range"
                  aria-label="Text size"
                  min={FONT_SIZE.min}
                  max={FONT_SIZE.max}
                  step={FONT_SIZE.step}
                  value={s.fontSize}
                  onChange={(e) => update({ fontSize: Number(e.target.value) })}
                  className="reader-range flex-1"
                />
                <button
                  type="button"
                  className={iconButton}
                  aria-label="Larger text"
                  disabled={s.fontSize >= FONT_SIZE.max}
                  onClick={() => update({ fontSize: s.fontSize + FONT_SIZE.step })}
                >
                  <Plus className="size-4" aria-hidden="true" />
                </button>
              </div>
            </Section>

            <Section title="Line spacing" value={s.lineHeight.toFixed(2)}>
              <input
                type="range"
                aria-label="Line spacing"
                min={LINE_HEIGHT.min}
                max={LINE_HEIGHT.max}
                step={LINE_HEIGHT.step}
                value={s.lineHeight}
                onChange={(e) => update({ lineHeight: Number(e.target.value) })}
                className="reader-range w-full"
              />
            </Section>

            <Section title="Margins">
              <div role="group" aria-label="Margins" className="grid grid-cols-3 gap-2">
                {MARGINS.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    aria-pressed={s.margins === m.value}
                    onClick={() => update({ margins: m.value })}
                    className={cn(optionClass, 'flex flex-col items-center gap-1.5 px-2 py-2')}
                  >
                    <span className="flex h-7 w-6 flex-col justify-center gap-[3px] rounded-[3px] border bg-card" aria-hidden="true">
                      {[0, 1, 2, 3].map((i) => (
                        <span key={i} className={cn('h-px bg-current opacity-60', m.bar)} />
                      ))}
                    </span>
                    <span className="text-xs">{m.label}</span>
                  </button>
                ))}
              </div>
            </Section>

            <p
              className="rounded-2xl border bg-card px-4 py-3 text-foreground"
              style={{ fontFamily: FONT_STACK[s.font], fontSize: Math.min(s.fontSize, 20), lineHeight: s.lineHeight }}
            >
              A columnar engine reads only the columns a query needs.
            </p>
            <Popover.Close asChild>
              <button
                type="button"
                className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Done
              </button>
            </Popover.Close>
          </div>
          <Popover.Arrow className="fill-popover" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
