/** Browsers normalize backslashes and control characters: accept only local paths. */
export function safeRedirect(target?: string): string | undefined {
  if (!target || !target.startsWith('/') || target.startsWith('//') || target.includes('\\')) return undefined
  if (Array.from(target).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return undefined
  return target
}
