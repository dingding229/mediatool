import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  APIError,
  createApiMiddleware,
  parseRetryAfter,
  responseStatus,
  SESSION_EXPIRED_EVENT,
  unwrap,
} from './client'

describe('Typed API client middleware & unwrap (A1)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('injects X-Requested-With on mutations and omits it on GET', async () => {
    const mw = createApiMiddleware()
    const getReq = new Request('http://localhost/api/v1/system/runtime', { method: 'GET' })
    const postReq = new Request('http://localhost/api/v1/integrations', { method: 'POST' })

    const outGet = (await mw.onRequest?.({
      request: getReq,
      schemaPath: '/api/v1/system/runtime',
      params: {},
      id: '1',
      options: {} as never,
    })) as Request
    const outPost = (await mw.onRequest?.({
      request: postReq,
      schemaPath: '/api/v1/integrations',
      params: {},
      id: '2',
      options: {} as never,
    })) as Request

    expect(outGet.headers.get('X-Requested-With')).toBeNull()
    expect(outPost.headers.get('X-Requested-With')).toBe('media-tool')
  })

  it('dispatches SESSION_EXPIRED_EVENT on 401 for non-auth routes only', async () => {
    const mw = createApiMiddleware()
    const listener = vi.fn()
    window.addEventListener(SESSION_EXPIRED_EVENT, listener)

    await mw.onResponse?.({
      request: new Request('http://localhost/api/v1/auth/session'),
      response: new Response('{}', { status: 401 }),
      schemaPath: '/api/v1/auth/session',
      params: {},
      id: '1',
      options: {} as never,
    })
    expect(listener).not.toHaveBeenCalled()

    await mw.onResponse?.({
      request: new Request('http://localhost/api/v1/dashboard/summary'),
      response: new Response('{}', { status: 401 }),
      schemaPath: '/api/v1/dashboard/summary',
      params: {},
      id: '2',
      options: {} as never,
    })
    expect(listener).toHaveBeenCalledTimes(1)
    window.removeEventListener(SESSION_EXPIRED_EVENT, listener)
  })

  it('unwraps success payload with responseStatus and converts error envelope with reason/Retry-After/X-Request-ID', () => {
    const okRes = new Response('{}', { status: 202 })
    const data = unwrap({ data: { data: { id: 'run-1' } }, response: okRes })
    expect(data).toEqual({ id: 'run-1' })
    expect(responseStatus(data)).toBe(202)

    const errRes = new Response('{}', {
      status: 429,
      headers: { 'X-Request-ID': 'req-42', 'Retry-After': '15' },
    })
    try {
      unwrap({
        error: {
          error: {
            code: 'rate_limited',
            message: '请求过于频繁',
            reason: 'timeout',
          },
        },
        response: errRes,
      })
      expect.unreachable('should have thrown APIError')
    } catch (e) {
      expect(e).toBeInstanceOf(APIError)
      const apiErr = e as APIError
      expect(apiErr.status).toBe(429)
      expect(apiErr.code).toBe('rate_limited')
      expect(apiErr.reason).toBe('timeout')
      expect(apiErr.requestId).toBe('req-42')
      expect(apiErr.retryAfterSeconds).toBe(15)
    }
  })

  it('parses numeric Retry-After headers', () => {
    expect(parseRetryAfter('30')).toBe(30)
    expect(parseRetryAfter(null)).toBeUndefined()
  })
})
