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

export async function pinOpsBackup(id: string, pinned: boolean) {
  const res = await openapiClient.POST('/api/v1/ops/backups/{id}/pin', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { pinned, confirm: true },
  })
  return unwrap(res)
}

export async function drillOpsBackup(id: string) {
  const res = await openapiClient.POST('/api/v1/ops/backups/{id}/drill', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  return unwrap(res)
}

export async function cleanupOpsDrill(id: string) {
  const res = await openapiClient.POST('/api/v1/ops/drills/{id}/cleanup', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  return unwrap(res)
}

export async function deleteOpsBackup(id: string) {
  const res = await openapiClient.POST('/api/v1/ops/backups/{id}/delete', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  return unwrap(res)
}

export type OpsPolicySaveInput =
  paths['/api/v1/ops/policy']['put']['requestBody']['content']['application/json']

export async function saveOpsPolicy(input: OpsPolicySaveInput) {
  const res = await openapiClient.PUT('/api/v1/ops/policy', {
    params: { header: CSRF_HEADER },
    body: input,
  })
  return unwrap(res)
}

export interface OpsWebRestorePreview {
  id: string
  digest: string
  confirmText: string
}

export async function previewWebRestore(backupId: string): Promise<OpsWebRestorePreview> {
  const res = await openapiClient.POST('/api/v1/ops/restores/preview', {
    params: { header: CSRF_HEADER },
    body: { backupId },
  })
  const data = unwrap(res) as {
    id?: string
    digest?: string
    confirmText?: string
    request?: { id?: string; digest?: string }
  }
  return {
    id: data.id || data.request?.id || '',
    digest: data.digest || data.request?.digest || '',
    confirmText: data.confirmText || '',
  }
}

export async function executeWebRestore(id: string, digest: string, text: string) {
  const res = await openapiClient.POST('/api/v1/ops/restores/{id}/execute', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { digest, text },
  })
  return unwrap(res)
}

export async function reconcileWebRestore(id: string) {
  const res = await openapiClient.POST('/api/v1/ops/restores/{id}/reconcile', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  return unwrap(res)
}

export interface OpsRequestPreview {
  id: string
  digest: string
  confirmText: string
  command?: string
}

export async function previewOpsRequest(kind: string, id: string): Promise<OpsRequestPreview> {
  const res = await openapiClient.POST('/api/v1/ops/requests/preview', {
    params: { header: CSRF_HEADER },
    body: { kind, id },
  })
  const data = unwrap(res) as {
    request?: { id?: string; digest?: string }
    confirmText?: string
    command?: string
  }
  return {
    id: data.request?.id || '',
    digest: data.request?.digest || '',
    confirmText: data.confirmText || '',
    command: data.command,
  }
}

export async function approveOpsRequest(id: string, digest: string, text: string) {
  const res = await openapiClient.POST('/api/v1/ops/requests/{id}/approve', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { digest, text, confirm: true },
  })
  return unwrap(res)
}

export async function cancelOpsRequest(id: string) {
  const res = await openapiClient.POST('/api/v1/ops/requests/{id}/cancel', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  return unwrap(res)
}

export async function verifyOpsRequest(id: string) {
  const res = await openapiClient.POST('/api/v1/ops/requests/{id}/verify', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  return unwrap(res)
}

export interface TrendMetricPoint {
  ts: number
  value: number
}

export interface NormalizedTrendRow {
  createdAt: string
  memoryPercent: number | null
  diskFreeGB: number | null
  load1: number | null
  loadPerCPU: number | null
  jobSeconds: number | null
  pendingJobs: number | null
  processMiB: number | null
  failedJobs10m: number | null
  successRate: number | null
}

export type TrendMetricKey = Exclude<keyof NormalizedTrendRow, 'createdAt'>

export const TREND_METRIC_DEFS: ReadonlyArray<{
  key: TrendMetricKey
  title: string
  unit: string
}> = [
  { key: 'memoryPercent', title: '内存使用率', unit: '%' },
  { key: 'diskFreeGB', title: '剩余空间', unit: 'GiB' },
  { key: 'load1', title: '系统负载（1 分钟平均）', unit: '' },
  { key: 'loadPerCPU', title: '每 CPU 负载', unit: '' },
  { key: 'jobSeconds', title: '任务执行耗时', unit: '秒' },
  { key: 'pendingJobs', title: '待处理任务', unit: '条' },
  { key: 'processMiB', title: '应用堆内存', unit: 'MiB' },
  { key: 'failedJobs10m', title: '十分钟失败任务', unit: '条' },
  { key: 'successRate', title: '十分钟任务成功率', unit: '%' },
]

export function normalizeTrendRows(
  rows: ReadonlyArray<Record<string, unknown> | null | undefined>,
): NormalizedTrendRow[] {
  const out: NormalizedTrendRow[] = []
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue
    const num = (k: string): number | null => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? (r[k] as number) : null)
    const succ = num('succeededJobs10m')
    const fail = num('failedJobs10m')
    const total = succ !== null && fail !== null ? succ + fail : 0
    const processBytes = num('processBytes')
    out.push({
      createdAt: typeof r.at === 'string' ? r.at : typeof r.createdAt === 'string' ? r.createdAt : '',
      memoryPercent: num('memoryPercent'),
      diskFreeGB: num('diskFreeGB'),
      load1: num('load1'),
      loadPerCPU: num('loadPerCPU'),
      jobSeconds: num('jobSeconds'),
      pendingJobs: num('pendingJobs'),
      processMiB: processBytes !== null ? processBytes / 1048576 : null,
      failedJobs10m: fail,
      successRate: total > 0 && succ !== null ? (succ / total) * 100 : null,
    })
  }
  return out
}

export function splitTrendSegments(
  rows: NormalizedTrendRow[],
  metric: TrendMetricKey,
  gapMs: number,
): TrendMetricPoint[][] {
  const segments: TrendMetricPoint[][] = []
  let current: TrendMetricPoint[] = []
  let prevTs: number | null = null
  for (const row of rows) {
    const ts = Date.parse(row.createdAt)
    const val = row[metric]
    if (!Number.isFinite(ts) || typeof val !== 'number' || !Number.isFinite(val)) {
      if (current.length > 0) {
        segments.push(current)
        current = []
      }
      prevTs = null
      continue
    }
    if (prevTs !== null && ts - prevTs > gapMs && current.length > 0) {
      segments.push(current)
      current = []
    }
    current.push({ ts, value: val })
    prevTs = ts
  }
  if (current.length > 0) segments.push(current)
  return segments
}

export interface BackupStateMeta {
  label: string
  variant: 'success' | 'warning' | 'info' | 'destructive' | 'secondary'
  inProgress: boolean
}

export function backupStateMeta(state?: string | null, completedAt?: string | null): BackupStateMeta {
  const s = (state ?? '').toLowerCase()
  if (s === 'pending' || s === 'queued') {
    return { label: '排队中', variant: 'warning', inProgress: true }
  }
  if (s === 'running' || s === 'in_progress' || s === 'backing_up') {
    return { label: '备份中', variant: 'info', inProgress: true }
  }
  if (s === 'failed' || s === 'error') {
    return { label: '失败', variant: 'destructive', inProgress: false }
  }
  if (completedAt || s === 'succeeded' || s === 'verified' || s === 'completed') {
    return { label: '已校验归档', variant: 'success', inProgress: false }
  }
  return { label: '处理中', variant: 'warning', inProgress: true }
}

export function formatOpsLocalTime(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/**
 * Protects in-progress backups, pinned backups, and the latest verified rollback backup from deletion.
 */
export function backupDeleteGuard(
  target: { id: string; pinned?: boolean; state?: string; completedAt?: string | null; createdAt?: string },
  allBackups: Array<{ id: string; pinned?: boolean; state?: string; completedAt?: string | null; createdAt?: string }>,
): { allowed: boolean; reason: string } {
  if (backupStateMeta(target.state, target.completedAt).inProgress) {
    return { allowed: false, reason: '备份正在进行中，完成后方可删除' }
  }
  if (target.pinned) {
    return { allowed: false, reason: '已固定（Pin）的备份受保护，请先取消固定后再删除' }
  }
  const verified = allBackups
    .filter((b) => b.state === 'succeeded' || b.state === 'verified' || Boolean(b.completedAt))
    .sort((a, b) => Date.parse(b.createdAt ?? '') - Date.parse(a.createdAt ?? ''))
  if (verified.length > 0 && verified[0].id === target.id) {
    return { allowed: false, reason: '最近的已校验回滚备份不可删除，以保留安全回滚基线' }
  }
  return { allowed: true, reason: '' }
}

export function matchesConfirmPhrase(expected: string, typed: string): boolean {
  return expected.trim().length > 0 && typed.trim() === expected.trim()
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

export async function getTaskControlStatus(kind: string, id: string) {
  const res = await openapiClient.GET('/api/v1/tasks/{kind}/{id}', {
    params: { path: { kind, id } },
  })
  return unwrap(res)
}

export async function controlTask(
  kind: string,
  id: string,
  action: 'retry' | 'cancel' | 'pause' | 'resume',
  revision: number,
) {
  const res = await openapiClient.POST('/api/v1/tasks/{kind}/{id}/{action}', {
    params: { path: { kind, id, action }, header: CSRF_HEADER },
    body: { confirm: true, revision },
  })
  return unwrap(res)
}

export async function resumeOpsMaintenance(revision?: number) {
  const res = await openapiClient.POST('/api/v1/ops/resume', {
    params: { header: CSRF_HEADER },
    body: { confirm: true, revision },
  })
  return unwrap(res)
}

export interface SystemOperationRecord {
  id: string
  kind?: string
  state?: string
  message?: string
  updatedAt?: string
}

export async function listSystemOperations(): Promise<SystemOperationRecord[]> {
  const res = await openapiClient.GET('/api/v1/system/operations')
  const raw = unwrap(res)
  const out: SystemOperationRecord[] = []
  if (raw.postgres) {
    out.push({
      id: 'postgres',
      kind: 'PostgreSQL',
      state: raw.postgres.state,
      message: raw.postgres.message || `延迟 ${raw.postgres.latencyMs} ms`,
    })
  }
  if (raw.migration !== null && raw.migration !== undefined) {
    out.push({
      id: 'migration',
      kind: '数据库 Schema',
      state: `v${raw.migration}`,
      message: raw.databaseBytes ? `占用 ${(raw.databaseBytes / (1024 * 1024)).toFixed(1)} MiB` : undefined,
    })
  }
  if (raw.pendingNotifications !== null && raw.pendingNotifications !== undefined) {
    out.push({
      id: 'notifications',
      kind: '待发通知队列',
      state: String(raw.pendingNotifications),
    })
  }
  if (Array.isArray(raw.workers)) {
    out.push({
      id: 'workers',
      kind: '后台 Worker 心跳',
      state: `${raw.workers.length} 个`,
    })
  }
  return out
}
