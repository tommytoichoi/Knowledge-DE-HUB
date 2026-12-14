/*
 * Anonymous reader id for reading events (ANA-01): a random id made once and kept in
 * localStorage, so events of a guest can be counted as one reader. It says nothing about
 * the person.
 */

export const ANON_ID_KEY = 'dehub.anon'
/** Same rule as the API. */
export const ANON_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/

type IdStorage = Pick<Storage, 'getItem' | 'setItem'>

/** Used when storage is blocked: one id for as long as the page lives. */
let memoryId: string | null = null

export function randomAnonId(): string {
  const c = globalThis.crypto
  if (typeof c?.randomUUID === 'function') return c.randomUUID()
  // randomUUID needs a secure context (https or localhost); plain http on a LAN has none.
  const bytes = new Uint8Array(16)
  if (typeof c?.getRandomValues === 'function') c.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function defaultStorage(): IdStorage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null // storage blocked by the browser
  }
}

export function getAnonId(storage: IdStorage | null = defaultStorage(), create: () => string = randomAnonId): string {
  try {
    const stored = storage?.getItem(ANON_ID_KEY)
    if (stored && ANON_ID_PATTERN.test(stored)) return stored
  } catch {
    /* fall through to a fresh id */
  }
  if (memoryId) return memoryId
  const id = create()
  try {
    storage?.setItem(ANON_ID_KEY, id)
    if (storage) return id
  } catch {
    /* private mode / quota: keep it in memory */
  }
  memoryId = id
  return id
}
