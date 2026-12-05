import { CSRF_HEADER, openapiClient, unwrap, type components, type paths } from './client'

export type AccessSettings = components['schemas']['modules_settings_Access']
export type ExternalApiKey = components['schemas']['modules_externalapi_Key']
export type ApplicationSettingsRecord = components['schemas']['modules_settings_Record']
export type ApplicationSettingsValue = components['schemas']['modules_settings_Value']
export type ClassificationGroup = components['schemas']['modules_classification_Group']
export type ClassificationRule = components['schemas']['modules_classification_Rule']
export type ClassificationPolicy = components['schemas']['modules_classification_Policy']

export const NAMING_FIELDS = [
  'title',
  'year',
  'season',
  'episode',
  'season_episode',
  'resolution',
  'videoFormat',
  'source',
  'codec',
  'group',
  'ext',
  'original',
] as const

export type NamingField = (typeof NAMING_FIELDS)[number]

export const NAMING_FIELD_LABELS: Record<NamingField, string> = {
  title: '片名 / 剧名',
  year: '年份',
  season: '季号（如 01）',
  episode: '集号（如 01）',
  season_episode: '季集标识（如 S01E01）',
  resolution: '分辨率（如 2160p）',
  videoFormat: '视频格式（如 HDR/DV）',
  source: '片源（如 BluRay/WEB-DL）',
  codec: '编码（如 H265）',
  group: '制作组',
  ext: '扩展名',
  original: '原始文件名',
}

export function insertNamingField(
  value: string,
  field: string,
  start = value.length,
  end = start,
): { value: string; cursor: number } {
  const token = `{${field}}`
  const from = Math.max(0, Math.min(start, value.length))
  const to = Math.max(from, Math.min(end, value.length))
  return {
    value: value.slice(0, from) + token + value.slice(to),
    cursor: from + token.length,
  }
}

export interface NamingValidationResult {
  movieTemplate: string
  seriesTemplate: string
  valid: boolean
}

export function validateNamingTemplates(input: {
  movieTemplate: string
  seriesTemplate: string
}): NamingValidationResult {
  const check = (raw: string, label: string): string => {
    const trimmed = raw.trim()
    if (!trimmed) return `请填写${label}`
    if (trimmed.startsWith('/') || trimmed.startsWith('\\')) return `${label}不支持绝对路径`
    if (trimmed.includes('..')) return `${label}不支持上级目录（..）`
    return ''
  }
  const movieTemplate = check(input.movieTemplate, '电影命名模板')
  const seriesTemplate = check(input.seriesTemplate, '剧集命名模板')
  return { movieTemplate, seriesTemplate, valid: !movieTemplate && !seriesTemplate }
}

export interface AutomationValidationResult {
  searchCacheSeconds: string
  tmdbCacheSeconds: string
  subscriptionCron: string
  valid: boolean
}

export function validateAutomationSettings(input: {
  searchCacheSeconds: string
  tmdbCacheSeconds: string
  subscriptionCron: string
}): AutomationValidationResult {
  const checkInt = (raw: string, min: number, max: number, label: string): string => {
    const trimmed = raw.trim()
    if (!trimmed || !/^\d+$/.test(trimmed)) return `${label}须为整数`
    const n = Number(trimmed)
    if (!Number.isSafeInteger(n) || n < min || n > max) {
      return `${label}范围须在 ${min} 至 ${max} 秒之间`
    }
    return ''
  }
  const searchCacheSeconds = checkInt(input.searchCacheSeconds, 0, 86400, '站点搜索缓存有效期')
  const tmdbCacheSeconds = checkInt(input.tmdbCacheSeconds, 0, 2592000, 'TMDB 搜索缓存有效期')
  const cronTrimmed = input.subscriptionCron.trim()
  const cronParts = cronTrimmed.split(/\s+/).filter(Boolean)
  const subscriptionCron =
    cronParts.length !== 5 ? '订阅调度 Cron 须为 5 段表达式（例如 */30 * * * *）' : ''
  return {
    searchCacheSeconds,
    tmdbCacheSeconds,
    subscriptionCron,
    valid: !searchCacheSeconds && !tmdbCacheSeconds && !subscriptionCron,
  }
}

export type AccessSettingsRecord = NonNullable<
  paths['/api/v1/settings/access']['get']['responses']['200']['content']['application/json']['data']
>
export type ClassificationRecord = NonNullable<
  paths['/api/v1/classification']['get']['responses']['200']['content']['application/json']['data']
>
export type OnlineUpdateStatus = NonNullable<
  paths['/api/v1/system/online-update']['get']['responses']['200']['content']['application/json']['data']
>
export type IdleUpdateStatus = NonNullable<
  paths['/api/v1/system/online-update/idle']['get']['responses']['200']['content']['application/json']['data']
>
export type UpdateCheckStatus = NonNullable<
  paths['/api/v1/system/updates']['get']['responses']['200']['content']['application/json']['data']
>
export type SystemVersionInfo = NonNullable<
  paths['/api/v1/system/version']['get']['responses']['200']['content']['application/json']['data']
>

export async function getAccessSettings(): Promise<AccessSettingsRecord> {
  const res = await openapiClient.GET('/api/v1/settings/access')
  return unwrap(res)
}

export async function saveAccessSettings(
  body: paths['/api/v1/settings/access']['put']['requestBody']['content']['application/json'],
): Promise<AccessSettingsRecord> {
  const res = await openapiClient.PUT('/api/v1/settings/access', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function getClassificationConfig(): Promise<ClassificationRecord> {
  const res = await openapiClient.GET('/api/v1/classification')
  return unwrap(res)
}

export async function saveClassificationConfig(
  body: paths['/api/v1/classification']['put']['requestBody']['content']['application/json'],
): Promise<ClassificationRecord> {
  const res = await openapiClient.PUT('/api/v1/classification', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function saveApplicationSettings(
  body: paths['/api/v1/settings/application']['put']['requestBody']['content']['application/json'],
): Promise<ApplicationSettingsRecord> {
  const res = await openapiClient.PUT('/api/v1/settings/application', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export type NamingPreviewResult = NonNullable<
  paths['/api/v1/settings/naming-preview']['post']['responses']['200']['content']['application/json']['data']
>

export async function previewNamingTemplates(body: {
  movieTemplate: string
  seriesTemplate: string
}): Promise<NamingPreviewResult> {
  const res = await openapiClient.POST('/api/v1/settings/naming-preview', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export type ExternalApiKeyItem = NonNullable<
  paths['/api/v1/external-api/keys']['get']['responses']['200']['content']['application/json']['data']
>[number]

export async function listExternalApiKeys(): Promise<ExternalApiKeyItem[]> {
  const res = await openapiClient.GET('/api/v1/external-api/keys')
  return unwrap(res) ?? []
}

export async function createExternalApiKey(
  body: paths['/api/v1/external-api/keys']['post']['requestBody']['content']['application/json'],
): Promise<ExternalApiKey> {
  const res = await openapiClient.POST('/api/v1/external-api/keys', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function revokeExternalApiKey(id: string): Promise<void> {
  const res = await openapiClient.POST('/api/v1/external-api/keys/{id}/revoke', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  unwrap(res)
}

export async function deleteExternalApiKey(id: string): Promise<void> {
  const res = await openapiClient.DELETE('/api/v1/external-api/keys/{id}', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  unwrap(res)
}

export const EXTERNAL_API_SCOPES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'status.read', label: '版本与状态只读' },
  { id: 'library.read', label: '媒体与播放文件只读' },
  { id: 'layout.preview', label: '分类与命名预览' },
  { id: 'tasks.read', label: '下载与上传状态只读' },
  { id: 'search.run', label: '创建站点搜索与读取结果' },
  { id: 'downloads.run', label: '创建真实下载任务（写入）' },
]

export async function revealExternalApiKey(
  id: string,
  action: 'view' | 'copy' = 'view',
): Promise<{ token: string }> {
  const res = await openapiClient.POST('/api/v1/external-api/keys/{id}/reveal', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { action },
  })
  const data = unwrap(res) as { token?: string }
  return { token: data.token ?? '' }
}

export interface ExternalApiCallItem {
  method: string
  path: string
  status: number
  clientIP: string
  createdAt?: string
}

export async function listExternalApiCalls(keyId?: string): Promise<ExternalApiCallItem[]> {
  const res = await openapiClient.GET('/api/v1/external-api/calls', {
    params: { query: { keyId: keyId || undefined, limit: '50' } },
  })
  const raw = unwrap(res)
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown[] }).items)
      ? (raw as { items: unknown[] }).items
      : []
  const out: ExternalApiCallItem[] = []
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as Record<string, unknown>
    out.push({
      method: typeof rec.method === 'string' ? rec.method : 'GET',
      path: typeof rec.path === 'string' ? rec.path : '',
      status: typeof rec.status === 'number' ? rec.status : 0,
      clientIP: typeof rec.clientIP === 'string' ? rec.clientIP : typeof rec.ip === 'string' ? rec.ip : '',
      createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : undefined,
    })
  }
  return out
}

export type AdminSessionItem = NonNullable<
  NonNullable<
    paths['/api/v1/auth/sessions']['get']['responses'][200]['content']['application/json']['data']
  >['items']
>[number]

export async function listAdminSessions(): Promise<AdminSessionItem[]> {
  const res = await openapiClient.GET('/api/v1/auth/sessions')
  return unwrap(res)?.items ?? []
}

export async function revokeAdminSession(id: string): Promise<void> {
  const res = await openapiClient.POST('/api/v1/auth/sessions/{id}/revoke', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  unwrap(res)
}

export type OnlineUpdateExecuteInput =
  paths['/api/v1/system/online-update']['post']['requestBody']['content']['application/json']

export async function executeOnlineUpdate(body: OnlineUpdateExecuteInput) {
  const res = await openapiClient.POST('/api/v1/system/online-update', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export type OnlineUpdateControlInput =
  paths['/api/v1/system/online-update/control']['post']['requestBody']['content']['application/json']

export async function controlOnlineUpdate(body: OnlineUpdateControlInput) {
  const res = await openapiClient.POST('/api/v1/system/online-update/control', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function changeAdminPassword(body: {
  currentPassword: string
  newPassword: string
  confirmPassword: string
}): Promise<void> {
  const res = await openapiClient.POST('/api/v1/auth/password', {
    params: { header: CSRF_HEADER },
    body,
  })
  unwrap(res)
}

export async function getSystemVersion(): Promise<SystemVersionInfo> {
  const res = await openapiClient.GET('/api/v1/system/version')
  return unwrap(res)
}

export async function getUpdateStatus(): Promise<UpdateCheckStatus> {
  const res = await openapiClient.GET('/api/v1/system/updates')
  return unwrap(res)
}

export async function triggerUpdateCheck(): Promise<UpdateCheckStatus> {
  const res = await openapiClient.POST('/api/v1/system/updates/check', {
    params: { header: CSRF_HEADER },
  })
  return unwrap(res)
}

export async function getOnlineUpdateStatus(): Promise<OnlineUpdateStatus> {
  const res = await openapiClient.GET('/api/v1/system/online-update')
  return unwrap(res)
}

export async function getIdleUpdateStatus(): Promise<IdleUpdateStatus> {
  const res = await openapiClient.GET('/api/v1/system/online-update/idle')
  return unwrap(res)
}

export const DEFAULT_IDLE_START_TIME = '02:00'
export const DEFAULT_IDLE_END_TIME = '05:00'
export const DEFAULT_IDLE_QUIET_MINUTES = 60

const HH_MM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/

export function validateIdleUpdateWindow(input: {
  startTime: string
  endTime: string
  quietMinutes: number
}): string | null {
  const start = input.startTime.trim()
  const end = input.endTime.trim()
  if (!HH_MM_PATTERN.test(start) || !HH_MM_PATTERN.test(end) || start === end) {
    return '时间段须为不同的合法HH:mm，安静时长须为15–360分钟整数'
  }
  if (!Number.isInteger(input.quietMinutes) || input.quietMinutes < 15 || input.quietMinutes > 360) {
    return '时间段须为不同的合法HH:mm，安静时长须为15–360分钟整数'
  }
  return null
}

export function buildIdleUpdatePayload(input: {
  enabled: boolean
  startTime?: string
  endTime?: string
  quietMinutes?: number
  revision?: number
  password?: string
  confirm?: boolean
}): {
  enabled: boolean
  startTime: string
  endTime: string
  quietMinutes: number
  revision: number
  password: string
  confirm: boolean
} {
  const startTime = (input.startTime ?? '').trim() || DEFAULT_IDLE_START_TIME
  const endTime = (input.endTime ?? '').trim() || DEFAULT_IDLE_END_TIME
  const quietMinutes =
    typeof input.quietMinutes === 'number' && Number.isFinite(input.quietMinutes) && input.quietMinutes > 0
      ? Math.trunc(input.quietMinutes)
      : DEFAULT_IDLE_QUIET_MINUTES
  return {
    enabled: input.enabled,
    startTime,
    endTime,
    quietMinutes,
    revision: input.revision && input.revision >= 1 ? input.revision : 1,
    password: input.enabled ? input.password ?? '' : '',
    confirm: input.enabled ? Boolean(input.confirm) : false,
  }
}

export async function saveIdleUpdateSettings(
  body: paths['/api/v1/system/online-update/idle']['put']['requestBody']['content']['application/json'],
): Promise<IdleUpdateStatus> {
  const res = await openapiClient.PUT('/api/v1/system/online-update/idle', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function saveUpdateCheckSettings(
  body: paths['/api/v1/system/updates/settings']['put']['requestBody']['content']['application/json'],
) {
  const res = await openapiClient.PUT('/api/v1/system/updates/settings', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export interface IdleUpdateConditionItem {
  key?: string
  label?: string
  name?: string
  passed?: boolean
  reason?: string
  message?: string
}

export interface IdleUpdateCheckResult {
  ready?: boolean
  timezone?: string
  checkedAt?: string
  conditions?: IdleUpdateConditionItem[]
  checks?: IdleUpdateConditionItem[]
}

export async function checkIdleUpdateConditions(): Promise<IdleUpdateCheckResult> {
  const res = await openapiClient.POST('/api/v1/system/online-update/idle/check', {
    params: { header: CSRF_HEADER },
  })
  const raw = unwrap(res)
  if (!raw || typeof raw !== 'object') return {}
  return raw as IdleUpdateCheckResult
}

export async function dismissUpdateNotice() {
  const res = await openapiClient.POST('/api/v1/system/updates/notice', {
    params: { header: CSRF_HEADER },
  })
  return unwrap(res)
}
