export function markdownLink(label: string, destination: string, image: boolean): string {
  const raw = destination.trim()
  if (!raw || (raw.includes('\\') || Array.from(raw).some(c => c.charCodeAt(0) < 32))) throw new Error('Use an HTTP(S) URL or a path starting with /.')
  const relative = raw.startsWith('/') && !raw.startsWith('//')
  let url: URL
  try { url = new URL(raw, 'https://local.invalid') } catch { throw new Error('Enter a valid URL.') }
  if ((!relative && !/^https?:\/\//i.test(raw)) || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Use an HTTP(S) URL or a path starting with /.')
  }
  const text = label.trim().replace(/\r?\n/g, ' ').replace(/[\\[\]]/g, '\\$&')
  if (!text) throw new Error(image ? 'Add an image description.' : 'Add link text.')
  const href = (relative ? `${url.pathname}${url.search}${url.hash}` : url.href).replace(/[<>]/g, c => encodeURIComponent(c))
  return `${image ? '!' : ''}[${text}](<${href}>)`
}
