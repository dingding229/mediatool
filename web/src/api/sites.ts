import { CSRF_HEADER, openapiClient, unwrap, type components, type paths } from './client'
import { connectionHealth, type ConnectionHealthLike } from './connections'

export type SiteDefinition = components['schemas']['modules_sites_Definition']
export type SiteMetricsSchedule = components['schemas']['modules_sitemetrics_ScheduleConfig']
export type SiteAccountView = NonNullable<
  paths['/api/v1/integrations']['get']['responses']['200']['content']['application/json']['data']
>[number]

export type PtTemplateCatalogResponse = NonNullable<
  paths['/api/v1/pt/templates']['get']['responses']['200']['content']['application/json']['data']
>
export type PtTemplateLoadInput =
  paths['/api/v1/pt/templates/load']['post']['requestBody']['content']['application/json']
export type SiteMetricsResponse = NonNullable<
  paths['/api/v1/sites/metrics']['get']['responses']['200']['content']['application/json']['data']
>
export type SiteMetricRecord = SiteMetricsResponse[number]
export type SiteCheckResult = components['schemas']['modules_integrations_CheckResult']

export interface SiteAccountSettingsView {
  siteId: string
  definitionId: string
  userAgent: string
  rssUrl: string
  userId: string
}

export interface PtTemplateItemView {
  id: string
  name: string
  domain: string
  loaded: boolean
}

export interface SiteMetricsCardView {
  accountId: string
  synced: boolean
  state: string
  stale: boolean
  message: string
  collectedAt: string | null
  attemptedAt: string | null
  username: string
  level: string
  uploaded: number | null
  downloaded: number | null
  ratio: number | null
  bonus: number | null
  seeding: number | null
  seedingBytes: number | null
  partial: boolean
  notes: string[]
}

export function extractSiteAccountSettings(acc: SiteAccountView): SiteAccountSettingsView {
  const s = acc.settings && typeof acc.settings === 'object' ? acc.settings : {}
  const str = (key: string) => (typeof s[key] === 'string' ? s[key] : '')
  const siteId = str('siteId') || str('definitionId')
  return {
    siteId,
    definitionId: str('definitionId') || siteId,
    userAgent: str('userAgent'),
    rssUrl: str('rssUrl'),
    userId: str('userId'),
  }
}

export function buildPtSiteAccountPayload(input: {
  siteId: string
  name: string
  enabled: boolean
  userAgent: string
  cookie: string
  rssUrl: string
  userId?: string
  passkey?: string
  editing?: SiteAccountView | null
}): {
  kind: 'ptsite'
  name: string
  enabled: boolean
  settings: Record<string, string>
  secrets: Record<string, string>
  revision?: number
} {
  const settings: Record<string, string> = { definitionId: input.siteId }
  const prev = input.editing?.settings
  if (prev && typeof prev === 'object') {
    for (const k of ['endpoint', 'userId', 'rssState', 'rssSource'] as const) {
      const val = prev[k]
      if (typeof val === 'string' && val.trim()) {
        settings[k] = val
      }
    }
  }
  if (input.userAgent.trim()) settings.userAgent = input.userAgent.trim()
  if (input.userId !== undefined) {
    if (input.userId.trim()) settings.userId = input.userId.trim()
    else delete settings.userId
  }
  const secrets: Record<string, string> = {}
  if (input.cookie.trim()) secrets.cookie = input.cookie.trim()
  if (input.rssUrl.trim()) secrets.rssUrl = input.rssUrl.trim()
  if (input.passkey?.trim()) secrets.passkey = input.passkey.trim()
  return {
    kind: 'ptsite',
    name: input.name.trim() || input.siteId,
    enabled: input.enabled,
    settings,
    secrets,
    ...(input.editing ? { revision: input.editing.revision } : {}),
  }
}

export function mapPtTemplates(resp: PtTemplateCatalogResponse | undefined): PtTemplateItemView[] {
  const raw = resp?.templates ?? []
  const out: PtTemplateItemView[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const id = typeof item.id === 'string' ? item.id : ''
    if (!id) continue
    out.push({
      id,
      name: typeof item.name === 'string' && item.name ? item.name : id,
      domain: typeof item.domain === 'string' ? item.domain : '',
      loaded: Boolean(item.loaded),
    })
  }
  return out
}

export interface SiteStatusMeta {
  label: string
  variant: 'success' | 'warning' | 'destructive' | 'secondary'
  detail: string
  needsCookieUpdate?: boolean
}

export function siteStatusMeta(
  acc: Pick<SiteAccountView, 'enabled' | 'lastCheckMessage'> & ConnectionHealthLike,
  metric: SiteMetricsCardView | undefined,
): SiteStatusMeta {
  if (!acc.enabled) {
    return { label: '已停用', variant: 'secondary', detail: '' }
  }
  if (metric?.state === 'failed') {
    const detail = metric.message || acc.lastCheckMessage || '请检查站点登录、Cookie 或网络连接'
    return {
      label: '采集失败',
      variant: 'destructive',
      detail,
      needsCookieUpdate: true,
    }
  }
  if (connectionHealth(acc) === 'failed') {
    const detail = acc.lastCheckMessage || '请检查站点登录、Cookie 或网络连接'
    const isAuthError = /cookie|登录|失效|认证|过期|未登录/i.test(detail)
    return {
      label: isAuthError ? '登录失效' : '检测失败',
      variant: 'destructive',
      detail,
      needsCookieUpdate: true,
    }
  }
  if (!metric || metric.state === 'not_synced') {
    return { label: '未采集', variant: 'secondary', detail: acc.lastCheckMessage || '尚未获取站点数据' }
  }
  if (metric.partial) {
    return {
      label: '部分数据',
      variant: 'warning',
      detail: metric.notes.join('；') || metric.message || '部分指标未取得',
    }
  }
  if (metric.stale) {
    return { label: '待更新', variant: 'warning', detail: '数据已过期，建议刷新' }
  }
  return { label: '正常', variant: 'success', detail: '' }
}

export interface SiteMetricsSummary {
  totalUploaded: number
  totalDownloaded: number
  totalSeeding: number
  totalSeedingBytes: number
  syncedCount: number
  failedCount: number
}

export function aggregateSiteMetrics(records: SiteMetricsCardView[]): SiteMetricsSummary {
  let totalUploaded = 0
  let totalDownloaded = 0
  let totalSeeding = 0
  let totalSeedingBytes = 0
  let syncedCount = 0
  let failedCount = 0
  for (const m of records) {
    if (m.synced) syncedCount += 1
    if (m.state === 'failed') failedCount += 1
    if (typeof m.uploaded === 'number' && m.uploaded > 0) totalUploaded += m.uploaded
    if (typeof m.downloaded === 'number' && m.downloaded > 0) totalDownloaded += m.downloaded
    if (typeof m.seeding === 'number' && m.seeding > 0) totalSeeding += m.seeding
    if (typeof m.seedingBytes === 'number' && m.seedingBytes > 0) totalSeedingBytes += m.seedingBytes
  }
  return { totalUploaded, totalDownloaded, totalSeeding, totalSeedingBytes, syncedCount, failedCount }
}

export function mapSiteMetricRecord(rec: SiteMetricRecord): SiteMetricsCardView {
  const m = rec.metrics
  const hasAnyMetric = Boolean(
    m &&
      (m.uploaded != null ||
        m.downloaded != null ||
        m.ratio != null ||
        m.bonus != null ||
        m.seeding != null ||
        m.seedingBytes != null ||
        m.username ||
        m.level),
  )
  const synced = Boolean(rec.collectedAt) || (rec.state !== 'not_synced' && hasAnyMetric)
  return {
    accountId: rec.accountId,
    synced,
    state: rec.state || 'not_synced',
    stale: Boolean(rec.stale),
    message: rec.message || '',
    collectedAt: rec.collectedAt ?? null,
    attemptedAt: rec.attemptedAt ?? null,
    username: m?.username || '',
    level: m?.level || '',
    uploaded: m?.uploaded ?? null,
    downloaded: m?.downloaded ?? null,
    ratio: m?.ratio ?? null,
    bonus: m?.bonus ?? null,
    seeding: m?.seeding ?? null,
    seedingBytes: m?.seedingBytes ?? null,
    partial: Boolean(m?.partial),
    notes: Array.isArray(m?.notes) ? m.notes : [],
  }
}

export async function getPtBrowserUA(): Promise<string> {
  const res = await openapiClient.GET('/api/v1/pt/ua')
  const data = unwrap(res) as { userAgent?: string } | undefined
  return data?.userAgent?.trim() || (typeof navigator !== 'undefined' ? navigator.userAgent : '')
}

export async function listLoadedSiteDefinitions(): Promise<SiteDefinition[]> {
  const res = await openapiClient.GET('/api/v1/sites/definitions')
  return unwrap(res) ?? []
}

export async function listPtTemplates(): Promise<PtTemplateCatalogResponse> {
  const res = await openapiClient.GET('/api/v1/pt/templates')
  return unwrap(res)
}

export async function loadPtTemplates(body: PtTemplateLoadInput) {
  const res = await openapiClient.POST('/api/v1/pt/templates/load', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function listSiteAccounts(): Promise<SiteAccountView[]> {
  const res = await openapiClient.GET('/api/v1/integrations')
  const items = unwrap(res) ?? []
  return items.filter((item) => item.kind === 'ptsite')
}

export async function createSiteAccount(
  body: paths['/api/v1/integrations']['post']['requestBody']['content']['application/json'],
): Promise<SiteAccountView> {
  const res = await openapiClient.POST('/api/v1/integrations', {
    params: { header: CSRF_HEADER },
    body: { ...body, kind: 'ptsite' },
  })
  return unwrap(res)
}

export async function updateSiteAccount(
  id: string,
  body: paths['/api/v1/integrations/{id}']['put']['requestBody']['content']['application/json'],
): Promise<SiteAccountView> {
  const res = await openapiClient.PUT('/api/v1/integrations/{id}', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { ...body, kind: 'ptsite' },
  })
  return unwrap(res)
}

export async function deleteSiteAccount(id: string): Promise<void> {
  const res = await openapiClient.DELETE('/api/v1/integrations/{id}', {
    params: { path: { id }, header: CSRF_HEADER },
  })
  unwrap(res)
}

export async function testSiteAccount(id: string): Promise<SiteCheckResult> {
  const res = await openapiClient.POST('/api/v1/integrations/{id}/test', {
    params: { path: { id }, header: CSRF_HEADER },
  })
  return unwrap(res)
}

export async function getSiteMetrics(): Promise<SiteMetricsResponse> {
  const res = await openapiClient.GET('/api/v1/sites/metrics')
  return unwrap(res)
}

export async function syncSiteMetrics(accountId?: string) {
  const res = await openapiClient.POST('/api/v1/sites/metrics/sync', {
    params: { header: CSRF_HEADER },
    body: accountId ? { accountId } : {},
  })
  return unwrap(res)
}

export async function getSiteMetricsSchedule(): Promise<SiteMetricsSchedule> {
  const res = await openapiClient.GET('/api/v1/sites/metrics/schedule')
  return unwrap(res)
}

export async function saveSiteMetricsSchedule(
  body: paths['/api/v1/sites/metrics/schedule']['put']['requestBody']['content']['application/json'],
): Promise<SiteMetricsSchedule> {
  const res = await openapiClient.PUT('/api/v1/sites/metrics/schedule', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}
