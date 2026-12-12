export function AutosaveStatus({ saving, error, dirty, enabled, savedAt, reason }: {
  saving: boolean
  error: Error | null
  dirty: boolean
  enabled: boolean
  savedAt: Date | null
  reason?: string
}) {
  return <p role="status" className={`text-xs leading-relaxed ${error ? 'text-destructive' : 'text-muted-foreground'}`}>
    {saving ? 'Saving draft… You can keep writing.'
      : error ? 'Autosave paused. Your changes are kept here. Use Save draft to retry, or reload to resolve a conflict.'
      : !enabled ? reason ?? 'Save this draft manually to continue.'
      : dirty ? 'Unsaved changes · autosave shortly.'
      : savedAt ? `Draft saved at ${savedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}.`
      : 'Autosave on · only your draft is saved.'}
  </p>
}
