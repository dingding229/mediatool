import createClient, { type Middleware } from 'openapi-fetch'
import type { components, paths } from './generated/schema'

export type { components, paths }

export const SESSION_EXPIRED_EVENT = 'media-tool:session-expired'

export const CSRF_HEADER = {
  'X-Requested-With': 'media-tool',
} as const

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
  status?: number
  code?: string
  reason?: string
  requestId?: string
  retryAfterSeconds?: number
} {
  if (err instanceof APIError) {
    return {
      message: err.message || '请求失败，请稍后重试',
      status: err.status || undefined,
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

export function createApiMiddleware(): Middleware {
  return {
    onRequest({ request }) {
      const method = request.method.toUpperCase()
      if (method !== 'GET' && method !== 'HEAD') {
        request.headers.set('X-Requested-With', 'media-tool')
      }
      return request
    },
    onResponse({ request, response }) {
      const url = new URL(
        request.url,
        typeof window !== 'undefined' ? window.location.origin : 'http://localhost',
      )
      if (
        response.status === 401 &&
        !url.pathname.startsWith('/api/v1/auth/') &&
        typeof window !== 'undefined'
      ) {
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
      }
      return response
    },
  }
}

const defaultBaseUrl =
  typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
    ? window.location.origin
    : 'http://localhost'

/**
 * Typed openapi-fetch client backed by web/src/api/generated/schema.d.ts.
 * All REST API calls in web/src/api/ must use this client so request/response
 * types are derived directly from OpenAPI `paths` and `components`.
 */
export const openapiClient = createClient<paths>({
  baseUrl: defaultBaseUrl,
  credentials: 'same-origin',
  fetch: (request: Request) => globalThis.fetch(request),
})

openapiClient.use(createApiMiddleware())

function extractErrorEnvelope(raw: unknown): ErrorEnvelope | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const candidate =
    record.error && typeof record.error === 'object'
      ? (record.error as Record<string, unknown>)
      : record
  if (
    typeof candidate.code === 'string' ||
    typeof candidate.message === 'string' ||
    typeof candidate.reason === 'string'
  ) {
    const flowRaw = candidate.flow
    const flow =
      flowRaw && typeof flowRaw === 'object'
        ? {
            phase: String((flowRaw as Record<string, unknown>).phase ?? ''),
            retryable: Boolean((flowRaw as Record<string, unknown>).retryable),
            nextAction: String((flowRaw as Record<string, unknown>).nextAction ?? ''),
            reason: String((flowRaw as Record<string, unknown>).reason ?? ''),
          }
        : undefined
    return {
      code: typeof candidate.code === 'string' ? candidate.code : undefined,
      message: typeof candidate.message === 'string' ? candidate.message : undefined,
      reason: typeof candidate.reason === 'string' ? candidate.reason : undefined,
      flow,
    }
  }
  return null
}

/**
 * Unwraps a typed openapi-fetch `{ data, error, response }` envelope (`{ data: T }`),
 * normalizing HTTP errors, `X-Request-ID`, `Retry-After`, `reason`, and `flow` into `APIError`.
 */
export function unwrap<TData>(result: {
  data?: { data: TData } | null
  error?: unknown
  response: Response
}): TData {
  const requestId = result.response.headers?.get('X-Request-ID') ?? ''
  const retryAfterSeconds = parseRetryAfter(result.response.headers?.get('Retry-After'))

  const errEnvelope = extractErrorEnvelope(result.error)
  if (!result.response.ok || errEnvelope) {
    const errMsg =
      errEnvelope?.message ||
      errEnvelope?.reason ||
      (result.response.ok
        ? '请求失败，请稍后重试'
        : '后端未返回有效数据，请检查服务与反向代理配置')
    throw new APIError(
      result.response.status,
      errEnvelope?.code ?? (result.error ? 'request_failed' : 'invalid_response'),
      errMsg,
      requestId,
      errEnvelope?.flow,
      retryAfterSeconds,
      errEnvelope?.reason,
    )
  }

  if (!result.data || typeof result.data !== 'object' || !('data' in result.data)) {
    throw new APIError(
      result.response.status,
      'invalid_response',
      '后端未返回有效数据，请检查服务与反向代理配置',
      requestId,
      undefined,
      retryAfterSeconds,
    )
  }

  const payload = result.data.data
  if (payload !== null && typeof payload === 'object') {
    responseStatuses.set(payload as object, result.response.status)
  }
  return payload
}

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
