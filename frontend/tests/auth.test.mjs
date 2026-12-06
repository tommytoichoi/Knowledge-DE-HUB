import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { getSession, login, logout, AuthApiError } from '../src/auth/api.ts'
import { safeRedirect } from '../src/auth/safe-redirect.ts'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

test('only local redirect paths are accepted', () => {
  assert.equal(safeRedirect('/books/sql?chapter=joins'), '/books/sql?chapter=joins')
  for (const target of [undefined, '//evil.example', '/\\evil.example', '/' + String.fromCharCode(10) + 'evil.example', 'https://evil.example']) assert.equal(safeRedirect(target), undefined)
})
test('missing sessions are anonymous; server failure is an error', async () => {
  globalThis.fetch = async () => new Response('', { status: 401 })
  assert.equal(await getSession(), null)
  globalThis.fetch = async () => new Response('', { status: 503 })
  await assert.rejects(getSession(), (error) => error instanceof AuthApiError && error.status === 503)
})
test('login sends JSON credentials and relies on the same-origin cookie', async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/v1/auth/login')
    assert.equal(options.credentials, 'same-origin')
    assert.deepEqual(JSON.parse(options.body), { email: 'reader@example.com', password: 'fixture-password' })
    return Response.json({ id: 'id', name: 'Reader', role: 'user' })
  }
  assert.deepEqual(await login('reader@example.com', 'fixture-password'), { id: 'id', name: 'Reader', role: 'user' })
})
test('logout uses POST and rejects failed server-side revocation', async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/v1/auth/logout')
    assert.equal(options.method, 'POST')
    return new Response(null, { status: 204 })
  }
  await logout()
  globalThis.fetch = async () => new Response('', { status: 500 })
  await assert.rejects(logout(), AuthApiError)
})
test('invalid role payloads and network failures are not accepted as sessions', async () => {
  globalThis.fetch = async () => Response.json({ id: 'id', name: 'Reader', role: 'owner' })
  await assert.rejects(getSession(), AuthApiError)
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await assert.rejects(getSession(), AuthApiError)
})
