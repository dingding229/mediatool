import { CSRF_HEADER, openapiClient, unwrap, type components, type paths } from './client'

export type JobItem = components['schemas']['modules_jobs_Job']
export type JobDetailItem = components['schemas']['modules_jobs_Detail']
export type JobsPageResponse = components['schemas']['modules_jobs_Page']
export type OpsBackup = components['schemas']['modules_maintenance_Backup']
export type OpsAlert = components['schemas']['modules_maintenance_Alert']
export type WebRestoreRecord = components['schemas']['modules_maintenance_WebRestore']
export type CacheEntry = components['schemas']['modules_cacheview_Entry']

export type OpsOverviewResponse = NonNullable<
  paths['/api/v1/ops']['get']['responses']['200']['content']['application/json']['data']
>
export type OpsRestoresResponse = NonNullable<
  paths['/api/v1/ops/restores']['get']['responses']['200']['content']['application/json']['data']
>
export type OpsTrendsResponse = NonNullable<
  paths['/api/v1/ops/trends']['get']['responses']['200']['content']['application/json']['data']
>
export type LogsQueryResponse = NonNullable<
  paths['/api/v1/logs/query']['get']['responses']['200']['content']['application/json']['data']
>
export type LogsSummaryResponse = NonNullable<
  paths['/api/v1/logs/summary']['get']['responses']['200']['content']['application/json']['data']
>
export type SystemStatusResponse = NonNullable<
  paths['/api/v1/system/status']['get']['responses']['200']['content']['application/json']['data']
>
export type CachePageResponse = NonNullable<
  paths['/api/v1/cache/{kind}']['get']['responses']['200']['content']['application/json']['data']
>

export interface LogEntryView {
  time: string
  displayTime: string
  level: string
  module: string
  message: string
  isHttp: boolean
  method?: string
  url?: string
  status?: number
  durationMs?: number
  location?: string
  clientIp?: string
  requestId?: string
  summary: string
  rawJson: string
  hasExtra: boolean
}

function asNonEmptyString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function formatLogTimestamp(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/**
 * Maps a raw Go slog JSON log record from /api/v1/logs/query into a structured view.
 * Preserves raw administrator values (full URL, 302 Location, etc.) per 2026-10-12 rule.
 */
export function mapLogEntry(raw: Record<string, unknown> | null | undefined): LogEntryView {
  const row = raw && typeof raw === 'object' ? raw : {}
  const time = asNonEmptyString(row.time) || asNonEmptyString(row.timestamp)
  const level = (asNonEmptyString(row.level) || 'INFO').toUpperCase()
  const module =
    asNonEmptyString(row.module) ||
    asNonEmptyString(row.component) ||
    asNonEmptyString(row.provider) ||
    'app'
  const message = asNonEmptyString(row.msg) || asNonEmptyString(row.message) || ''
  const method = asNonEmptyString(row.method) || undefined
  const url = asNonEmptyString(row.url) || asNonEmptyString(row.path) || undefined
  const status = asFiniteNumber(row.status)
  const durationMs = asFiniteNumber(row.durationMs)
  const location = asNonEmptyString(row.location) || undefined
  const clientIp = asNonEmptyString(row.clientIp) || undefined
  const requestId = asNonEmptyString(row.requestId) || undefined

  const isHttp = Boolean(method || url || status !== undefined)
  let summary = message
  if (isHttp) {
    const parts: string[] = []
    if (method) parts.push(method)
    if (url) parts.push(url)
    if (status !== undefined) parts.push(String(status))
    if (durationMs !== undefined) parts.push(`${durationMs}ms`)
    if (location) parts.push(`→ ${location}`)
    summary = parts.join(' ') || message || 'HTTP request'
  } else if (!summary) {
    const errText = asNonEmptyString(row.error) || asNonEmptyString(row.err)
    summary = errText || '(无消息正文)'
  }

  let rawJson = ''
  try {
    rawJson = JSON.stringify(row, null, 2)
  } catch {
    rawJson = String(row)
  }

  const coreKeys = new Set(['time', 'timestamp', 'level', 'module', 'msg', 'message'])
  const extraKeys = Object.keys(row).filter((k) => !coreKeys.has(k) && row[k] !== '' && row[k] !== null && row[k] !== undefined)

  return {
    time,
    displayTime: formatLogTimestamp(time),
    level,
    module,
    message,
    isHttp,
    method,
    url,
    status,
    durationMs,
    location,
    clientIp,
    requestId,
    summary,
    rawJson,
    hasExtra: extraKeys.length > 0 || summary.length > 140,
  }
}

export interface RestoreStatusLabel {
  label: string
  variant: 'success' | 'warning' | 'destructive' | 'secondary'
}

export function describeRestoreState(state?: string | null): RestoreStatusLabel {
  const s = (state || '').trim().toLowerCase()
  if (s === 'succeeded' || s === 'completed' || s === 'verified') {
    return { label: '已完成', variant: 'success' }
  }
  if (s === 'compensated' || s === 'rolled_back') {
    return { label: '已补偿回滚', variant: 'warning' }
  }
  if (s === 'failed' || s === 'error') {
    return { label: '恢复失败', variant: 'destructive' }
  }
  if (s === 'running' || s === 'queued' || s === 'pending' || s === 'importing') {
    return { label: '执行中', variant: 'warning' }
  }
  if (s === 'unknown' || s === 'reconciling') {
    return { label: '状态待核对', variant: 'warning' }
  }
  return { label: '未执行', variant: 'secondary' }
}

export async function listJobs(params?: {
  page?: number
  pageSize?: 10 | 25 | 30 | 50 | 100
  state?: string
  kind?: string
}) {
  const res = await openapiClient.GET('/api/v1/jobs/browse', {
    params: {
      query: {
        page: params?.page,
        pageSize: params?.pageSize ?? 25,
        state: params?.state || undefined,
        kind: params?.kind || undefined,
      },
    },
  })
  return unwrap(res)
}

export async function getJobDetail(id: string): Promise<JobItem> {
  const res = await openapiClient.GET('/api/v1/jobs/{id}', {
    params: { path: { id } },
  })
  return unwrap(res)
}

export async function getSystemHealthStatus(): Promise<SystemStatusResponse> {
  const res = await openapiClient.GET('/api/v1/system/status')
  return unwrap(res)
}

export async function getOpsTrends(hours = 24) {
  const res = await openapiClient.GET('/api/v1/ops/trends', {
    params: { query: { hours: String(hours) } },
  })
  return unwrap(res)
}

export async function getOpsOverview(): Promise<OpsOverviewResponse> {
  const res = await openapiClient.GET('/api/v1/ops')
  return unwrap(res)
}

export async function createOpsBackup() {
  const res = await openapiClient.POST('/api/v1/ops/backups', {
    params: { header: CSRF_HEADER },
    body: { confirm: true },
  })
  return unwrap(res)
}

export async function acknowledgeOpsAlert(code: string) {
  const res = await openapiClient.POST('/api/v1/ops/alerts/{code}/ack', {
    params: { path: { code }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  return unwrap(res)
}

export async function listOpsRestores(): Promise<WebRestoreRecord[]> {
  const res = await openapiClient.GET('/api/v1/ops/restores')
  return unwrap(res) ?? []
}

export async function queryLogs(params?: {
  level?: string
  module?: string
  keyword?: string
  instance?: string
}): Promise<LogsQueryResponse> {
  const res = await openapiClient.GET('/api/v1/logs/query', {
    params: {
      query: {
        level: params?.level || undefined,
        module: params?.module || undefined,
        keyword: params?.keyword || undefined,
        instance: params?.instance || undefined,
      },
    },
  })
  return unwrap(res)
}

export async function getLogsSummary(): Promise<LogsSummaryResponse> {
  const res = await openapiClient.GET('/api/v1/logs/summary')
  return unwrap(res)
}

export async function setLogLevel(level: string) {
  const res = await openapiClient.POST('/api/v1/logs/level', {
    params: { header: CSRF_HEADER },
    body: { level },
  })
  return unwrap(res)
}

export async function clearLogs() {
  const res = await openapiClient.POST('/api/v1/logs/clear', {
    params: { header: CSRF_HEADER },
    body: { confirm: true },
  })
  return unwrap(res)
}

export async function listCache(
  kind: string,
  params?: { page?: number; pageSize?: 10 | 25 | 30 | 50 | 100; q?: string },
): Promise<CachePageResponse> {
  const res = await openapiClient.GET('/api/v1/cache/{kind}', {
    params: {
      path: { kind },
      query: {
        page: params?.page ? String(params.page) : undefined,
        pageSize: params?.pageSize ?? 25,
        q: params?.q || undefined,
      },
    },
  })
  return unwrap(res)
}

export async function getCacheItemDetail(kind: string, id: string) {
  const res = await openapiClient.GET('/api/v1/cache/{kind}/{id}', {
    params: { path: { kind, id } },
  })
  return unwrap(res)
}

export async function clearCacheKind(kind: string) {
  const res = await openapiClient.POST('/api/v1/cache/{kind}/clear', {
    params: { path: { kind }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  return unwrap(res)
}

export async function deleteCacheItem(kind: string, id: string) {
  const res = await openapiClient.DELETE('/api/v1/cache/{kind}/{id}', {
    params: { path: { kind, id }, query: { confirm: 'true' }, header: CSRF_HEADER },
  })
  return unwrap(res)
}

export async function controlTask(
  kind: string,
  id: string,
  action: 'retry' | 'cancel' | 'pause' | 'resume',
  revision?: number,
) {
  const res = await openapiClient.POST('/api/v1/tasks/{kind}/{id}/{action}', {
    params: { path: { kind, id, action }, header: CSRF_HEADER },
    body: { confirm: true, revision },
  })
  return unwrap(res)
}
