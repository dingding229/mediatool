import { CSRF_HEADER, openapiClient, unwrap, type components, type paths } from './client'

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
