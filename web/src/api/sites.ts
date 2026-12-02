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

export async function testSiteAccount(id: string) {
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
