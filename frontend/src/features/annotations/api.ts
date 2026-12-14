import { parseAnnotation, parseAnnotationList, toAnnotationInput, toAnnotationPatch } from './annotation-items.ts'
import type { Annotation, AnnotationInput, AnnotationPatch } from './types'

export class AnnotationApiError extends Error {
  status: number
  /** `error.code` of the reply, when it had one. */
  code: string
  /** `error.fields` of a 422: which fields were refused. */
  fields: Record<string, unknown>
  constructor(status: number, message: string, code = '', fields: Record<string, unknown> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.fields = fields
  }
}

const BASE = '/api/v1/me/annotations'
const JSON_HEADERS = { 'Content-Type': 'application/json' }
const one = (id: string) => `${BASE}/${encodeURIComponent(id)}`

/** The error of a failed reply: status + the API's `{"error":{"code","fields"}}` when it can be read. */
async function failure(response: Response, message: string): Promise<AnnotationApiError> {
  let code = ''
  let fields: Record<string, unknown> = {}
  try {
    const body = (await response.json()) as { error?: { code?: unknown; fields?: unknown } } | null
    if (typeof body?.error?.code === 'string') code = body.error.code
    if (body?.error?.fields && typeof body.error.fields === 'object') fields = body.error.fields as Record<string, unknown>
  } catch {
    /* no readable body: the status says enough */
  }
  return new AnnotationApiError(response.status, message, code, fields)
}

/**
 * The learner's highlights in one book, oldest first. 401 for guests, 403 for admins, 404
 * when the book is unknown or not published.
 */
export async function getAnnotations(bookSlug: string, signal?: AbortSignal): Promise<Annotation[]> {
  const timeout = AbortSignal.timeout(10_000)
  let response: Response
  try {
    response = await fetch(`${BASE}?book=${encodeURIComponent(bookSlug)}`, { credentials: 'same-origin', cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new AnnotationApiError(0, 'Cannot reach the server.')
  }
  if (!response.ok) throw await failure(response, 'Could not load your highlights.')
  try {
    return parseAnnotationList(await response.json())
  } catch {
    return [] // an empty or unreadable body is "no highlights", not a broken reader
  }
}

async function send(url: string, method: 'POST' | 'PATCH' | 'DELETE', body: unknown, message: string): Promise<Response> {
  let response: Response
  try {
    response = await fetch(url, {
      method,
      ...(body === undefined ? {} : { headers: JSON_HEADERS, body: JSON.stringify(body) }),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw new AnnotationApiError(0, 'Cannot reach the server.')
  }
  if (!response.ok) throw await failure(response, message)
  return response
}

async function item(response: Response): Promise<Annotation | null> {
  try {
    return parseAnnotation(await response.json())
  } catch {
    return null
  }
}

/** Create a highlight. Resolves with the saved item, or null when the reply cannot be read. */
export async function createAnnotation(input: AnnotationInput): Promise<Annotation | null> {
  return item(await send(BASE, 'POST', toAnnotationInput(input), 'Could not save your highlight.'))
}

/** Change the colour and / or the note of a highlight. */
export async function patchAnnotation(id: string, patch: AnnotationPatch): Promise<Annotation | null> {
  return item(await send(one(id), 'PATCH', toAnnotationPatch(patch), 'Could not save your change.'))
}

/** Remove a highlight. 404 when it is unknown (or already removed). */
export async function deleteAnnotation(id: string): Promise<void> {
  await send(one(id), 'DELETE', undefined, 'Could not remove your highlight.')
}
