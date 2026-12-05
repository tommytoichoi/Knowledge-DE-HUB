import { useCallback, useSyncExternalStore } from 'react'

/** Live `matchMedia` result, e.g. `useMediaQuery('(prefers-reduced-motion: reduce)')`. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (cb: () => void) => {
      const mql = matchMedia(query)
      mql.addEventListener('change', cb)
      return () => mql.removeEventListener('change', cb)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches, () => false)
}
