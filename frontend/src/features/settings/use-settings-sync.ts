import { useEffect } from 'react'
import type { SessionUser } from '@/auth/auth-context'
import { applyReadingSettings, getReadingSettings, hasStoredReadingSettings, subscribeReadingSettings } from '@/reader/reading-settings'
import { getSettings, putSettings } from './api'
import { createSettingsSync } from './settings-sync'

/**
 * Reading settings follow the learner's account (RDR-05). Mounted once for the whole app:
 * the settings saved on the account are loaded when a learner is signed in, and every
 * change made in the reader is saved back. Guests and admins keep using this browser only.
 */
export function useSettingsSync(user: SessionUser | null) {
  const learnerId = user?.role === 'user' ? user.id : null
  useEffect(() => {
    if (!learnerId) return
    const sync = createSettingsSync({
      load: () => getSettings(),
      save: putSettings,
      getLocal: getReadingSettings,
      hasLocal: hasStoredReadingSettings,
      applyRemote: applyReadingSettings,
    })
    const unsubscribe = subscribeReadingSettings(() => sync.changed())
    void sync.start()
    const onHidden = () => { if (document.visibilityState === 'hidden') sync.flush() }
    const onLeave = () => sync.flush()
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onLeave)
    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onLeave)
      sync.dispose()
    }
  }, [learnerId])
}
