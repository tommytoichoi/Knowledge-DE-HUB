import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

/** One request at a time. A response only acknowledges the snapshot it actually saved. */
export function useDraftAutosave<T, S>(options: {
  value: T
  dirty: boolean
  enabled: boolean
  persist: (value: T) => Promise<S>
  accept: (saved: S, sent: T) => void
}) {
  const latest = useRef(options), active = useRef(true)
  const pending = useRef<Promise<boolean> | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  useLayoutEffect(() => { latest.current = options })
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const saveNow = useCallback((): Promise<boolean> => {
    if (pending.current) return pending.current
    const { value, persist } = latest.current
    setSaving(true)
    setError(null)
    const request = (async () => {
      try {
        const saved = await persist(value)
        if (active.current) {
          latest.current.accept(saved, value)
          setSavedAt(new Date())
        }
        return true
      } catch (cause) {
        if (active.current) setError(cause instanceof Error ? cause : new Error('The draft could not be saved.'))
        return false
      } finally {
        pending.current = null
        if (active.current) setSaving(false)
      }
    })()
    pending.current = request
    return request
  }, [])
  useEffect(() => {
    if (!options.enabled || !options.dirty || saving || error) return
    const timer = setTimeout(() => { void saveNow() }, 1800)
    return () => clearTimeout(timer)
  }, [options.enabled, options.dirty, options.value, saving, error, saveNow])
  return { saving, error, savedAt, saveNow, reset: () => { setError(null); setSavedAt(null) } }
}
