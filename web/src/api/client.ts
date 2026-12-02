import createClient from 'openapi-fetch'
import type { paths } from './generated/schema'

export const SESSION_EXPIRED_EVENT = 'media-tool:session-expired'

const responseStatuses = new WeakMap<object, number>()

export const responseStatus = (value: unknown): number | undefined =>
  value !== null && typeof value === 'object' ? responseStatuses.get(value) : undefined

export interface FlowStatus {
  phase: string
  retryable: boolean
  nextAction: string
  reason: string
}

export interface ErrorEnvelope {
  code?: string
  message?: string
  reason?: string
  flow?: FlowStatus
}

export class APIError extends Error {
  public readonly reason: string
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId: string = '',
    public readonly flow?: FlowStatus,
    public readonly retryAfterSeconds?: number,
    reason?: string,
  ) {
    super(message)
    this.name = 'APIError'
    this.reason = reason || flow?.reason || message
  }
}

export function parseRetryAfter(headerValue: string | null | undefined): number | undefined {
  if (!headerValue) return undefined
  const trimmed = headerValue.trim()
  if (/^\d+$/.test(trimmed)) {
    const secs = Number.parseInt(trimmed, 10)
    return Number.isFinite(secs) && secs >= 0 ? secs : undefined
  }
  const dateMs = Date.parse(trimmed)
  if (!Number.isNaN(dateMs)) {
    const diff = Math.ceil((dateMs - Date.now()) / 1000)
    return diff > 0 ? diff : 0
  }
  return undefined
}

export function formatApiError(err: unknown): {
  message: string
  code?: string
  reason?: string
  requestId?: string
  retryAfterSeconds?: number
} {
  if (err instanceof APIError) {
    return {
      message: err.message || '请求失败，请稍后重试',
      code: err.code,
      reason: err.reason,
      requestId: err.requestId || undefined,
      retryAfterSeconds: err.retryAfterSeconds,
    }
  }
  if (err instanceof Error) {
    return { message: err.message || '网络请求异常，请检查网络连接' }
  }
  return { message: '请求失败，请稍后重试' }
}

/**
 * Typed openapi-fetch client backed by web/src/api/generated/schema.d.ts.
 * Automatically injects same-origin credentials and X-Requested-With on mutations.
 */
export const openapiClient = createClient<paths>({
  baseUrl: '',
  credentials: 'same-origin',
})

openapiClient.use({
  onRequest({ request }) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      request.headers.set('X-Requested-With', 'media-tool')
    }
    return request
  },
  onResponse({ request, response }) {
    const url = new URL(request.url, typeof window !== 'undefined' ? window.location.origin : 'http://localhost')
    if (response.status === 401 && !url.pathname.startsWith('/api/v1/auth/') && typeof window !== 'undefined') {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
    }
    return response
  },
})

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }
  const method = (options.method || 'GET').toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') {
    headers.set('X-Requested-With', 'media-tool')
  }

  const normalizedPath = path.startsWith('/api/') ? path : `/api/v1${path}`
  const response = await fetch(normalizedPath, {
    ...options,
    method,
    headers,
    credentials: 'same-origin',
  })

  const requestId = response.headers?.get('X-Request-ID') ?? ''
  const retryAfterSeconds = parseRetryAfter(response.headers?.get('Retry-After'))

  let body: { data?: T; error?: ErrorEnvelope }
  try {
    body = (await response.json()) as { data?: T; error?: ErrorEnvelope }
  } catch {
    throw new APIError(
      response.status,
      'invalid_response',
      '后端未返回有效数据，请检查服务与反向代理配置',
      requestId,
      undefined,
      retryAfterSeconds,
    )
  }

  if (response.status === 401 && !path.startsWith('/auth/') && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  }

  if (!response.ok || body.error) {
    const errMsg = body.error?.message || body.error?.reason || '请求失败，请稍后重试'
    throw new APIError(
      response.status,
      body.error?.code ?? 'request_failed',
      errMsg,
      requestId,
      body.error?.flow,
      retryAfterSeconds,
      body.error?.reason,
    )
  }

  if (body.data !== null && typeof body.data === 'object') {
    responseStatuses.set(body.data as object, response.status)
  }
  return body.data as T
}

export const post = <T>(path: string, body?: unknown) =>
  request<T>(path, {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
  })

export const put = <T>(path: string, body?: unknown) =>
  request<T>(path, {
    method: 'PUT',
    body: body === undefined ? undefined : JSON.stringify(body),
  })

export const del = <T>(path: string, body?: unknown) =>
  request<T>(path, {
    method: 'DELETE',
    body: body === undefined ? undefined : JSON.stringify(body),
  })

export interface ListPage<T> {
  items: T[]
  total: number
  page?: number
  pageSize?: number
}

export function checkedPage<T>(value: ListPage<T>): ListPage<T> {
  if (!value || !Array.isArray(value.items) || !Number.isSafeInteger(value.total) || value.total < 0) {
    throw new Error('分页回执不完整，请重新读取。')
  }
  return value
}
