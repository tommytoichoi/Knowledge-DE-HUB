import { EyeOff, Send, Save } from 'lucide-react'
import { action, primaryAction } from '../components'
import type { Publication, PublicationStatus } from '../types'
export function PublicationControls({
  publication,
  dirty,
  busy,
  saveLabel = 'Save draft',
  canPublish = true,
  onPublish,
  onUnpublish,
}: {
  publication: Publication & { status: PublicationStatus }
  dirty: boolean
  busy: boolean
  saveLabel?: string
  canPublish?: boolean
  onPublish: () => void
  onUnpublish: () => void
}) {
  const ready =
    !dirty &&
    (publication.status !== 'published' || publication.hasUnpublishedChanges)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={action} disabled={busy || !dirty}>
          <Save className="size-4" aria-hidden="true" />
          {busy ? 'Working…' : saveLabel}
        </button>
        <button
          type="button"
          className={primaryAction}
          disabled={busy || !ready || !canPublish}
          onClick={onPublish}
        >
          <Send className="size-4" aria-hidden="true" />
          Publish
        </button>
        {publication.status === 'published' && (
          <button
            type="button"
            className={action}
            disabled={busy || dirty}
            onClick={onUnpublish}
          >
            <EyeOff className="size-4" aria-hidden="true" />
            Unpublish
          </button>
        )}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {dirty
          ? 'Changes are not published. Wait for the draft to save before publishing.'
          : publication.hasUnpublishedChanges
            ? 'Draft saved. Publish when it is ready for learners.'
            : publication.status === 'published'
              ? 'Learners are reading the last published version.'
              : 'This draft is not visible to learners.'}
      </p>
    </div>
  )
}
