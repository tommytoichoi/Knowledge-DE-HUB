import { useId, useState, type ReactNode } from 'react'
import { Dialog } from 'radix-ui'
import { useAuth } from '@/auth/auth-context'
import { AdminContentError } from './api'
import type { PublicationStatus } from './types'

export const control =
  'min-h-11 w-full rounded-xl border bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50'
export const action =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border bg-card px-4 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50'
export const primaryAction = `${action} border-primary bg-primary text-primary-foreground hover:bg-primary/85`
export function Status({ value }: { value: PublicationStatus }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${value === 'published' ? 'border-primary/25 bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}
    >
      {value === 'published' ? 'Published' : 'Draft'}
    </span>
  )
}
export function Field({
  label,
  error,
  children,
}: {
  label: string
  error?: string
  children: (id: string, description?: string) => ReactNode
}) {
  const id = useId(),
    description = error ? `${id}-error` : undefined
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {children(id, description)}
      {error && (
        <p id={description} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
export function ErrorNotice({
  error,
  retry,
}: {
  error: Error | null
  retry?: () => void
}) {
  const { retrySession } = useAuth()
  if (!error) return null
  const session =
    error instanceof AdminContentError &&
    (error.status === 401 || error.status === 403)
  return (
    <div className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
      <p role="alert" className="text-sm">
        {error.message}
      </p>
      {error instanceof AdminContentError &&
        Object.keys(error.fields).length > 0 && (
          <ul className="list-inside list-disc text-sm">
            {Object.entries(error.fields).map(([name, message]) => (
              <li key={name}>
                {name}: {message}
              </li>
            ))}
          </ul>
        )}
      {session ? (
        <button type="button" className={action} onClick={retrySession}>
          Check session
        </button>
      ) : (
        retry && (
          <button type="button" className={action} onClick={retry}>
            Try again
          </button>
        )
      )}
    </div>
  )
}
export function DeleteDialog({
  slug,
  label,
  description,
  busy,
  error,
  onDelete,
  onClose,
}: {
  slug: string
  label: string
  description: string
  busy: boolean
  error: Error | null
  onDelete: () => void
  onClose: () => void
}) {
  const [confirmation, setConfirmation] = useState('')
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" />
        <Dialog.Content
          onEscapeKeyDown={(e) => {
            if (busy) e.preventDefault()
          }}
          onInteractOutside={(e) => {
            if (busy) e.preventDefault()
          }}
          className="fixed left-1/2 top-1/2 z-50 w-[min(480px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 space-y-5 rounded-3xl border bg-card p-6 shadow-xl"
        >
          <Dialog.Title className="font-display text-3xl">
            Delete {label}?
          </Dialog.Title>
          <Dialog.Description className="text-sm text-muted-foreground">
            {description}
          </Dialog.Description>
          <Field label={`Type ${slug} to confirm`}>
            {(id) => (
              <input
                id={id}
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                autoComplete="off"
                className={control}
                disabled={busy}
              />
            )}
          </Field>
          <ErrorNotice error={error} />
          <div className="flex justify-end gap-3">
            <button
              type="button"
              className={action}
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${action} border-destructive/30 text-destructive`}
              disabled={confirmation !== slug || busy}
              onClick={onDelete}
            >
              {busy ? 'Deleting…' : 'Delete permanently'}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
