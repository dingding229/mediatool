import { afterEach, describe, expect, it, vi } from 'vitest'
import { APIError, checkedPage, formatApiError, parseRetryAfter, post, request, responseStatus, SESSION_EXPIRED_EVENT } from './client'
import { testExternalToken } from './external-test'

describe('API client contract', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sends same-origin credentials and X-Requested-With on mutations', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ data: { ok: true } }), {
        status: 201,
        headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'req-1' },
      }),
    )

    const result = await post<{ ok: boolean }>('/auth/login', { username: 'admin' })
    expect(result).toEqual({ ok: true })
    expect(responseStatus(result)).toBe(201)

    const [url, init] = fetchSpy.mock.calls[0]!
    expect(url).toBe('/api/v1/auth/login')
    expect(init?.credentials).toBe('same-origin')
    const headers = new Headers(init?.headers)
    expect(headers.get('X-Requested-With')).toBe('media-tool')
    expect(headers.get('Content-Type')).toBe('application/json')
  })

  it('parses error envelope reason, code, requestId, and Retry-After', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'rate_limited', message: '请求过于频繁', reason: '请 30 秒后重试' },
        }),
        {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'req-429', 'Retry-After': '30' },
        },
      ),
    )

    await expect(request('/system/status')).rejects.toMatchObject({
      status: 429,
      code: 'rate_limited',
      message: '请求过于频繁',
      reason: '请 30 秒后重试',
      requestId: 'req-429',
      retryAfterSeconds: 30,
    })

    const formatted = formatApiError(new APIError(429, 'rate_limited', '请求过于频繁', 'req-429', undefined, 30, '请 30 秒后重试'))
    expect(formatted.code).toBe('rate_limited')
    expect(formatted.retryAfterSeconds).toBe(30)
  })

  it('dispatches session-expired event on 401 outside /auth/', async () => {
    const onExpired = vi.fn()
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'unauthorized', message: '未登录' } }), { status: 401 }),
    )

    await expect(request('/system/status')).rejects.toBeInstanceOf(APIError)
    expect(onExpired).toHaveBeenCalledTimes(1)
    window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
  })

  it('tests external tokens strictly with credentials: omit', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"data":{}}', { status: 200 }))
    const res = await testExternalToken('tok_abc', '/system/status')
    expect(res.ok).toBe(true)
    const [url, init] = fetchSpy.mock.calls[0]!
    expect(url).toBe('/api/v1/system/status')
    expect(init?.credentials).toBe('omit')
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok_abc')
  })

  it('validates checkedPage and parseRetryAfter', () => {
    expect(checkedPage({ items: [1], total: 1 })).toEqual({ items: [1], total: 1 })
    expect(() => checkedPage({ items: [], total: -1 })).toThrow()
    expect(parseRetryAfter('45')).toBe(45)
    expect(parseRetryAfter(null)).toBeUndefined()
  })
})
