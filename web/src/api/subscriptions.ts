import { CSRF_HEADER, openapiClient, unwrap, type components, type ListPage, type paths } from './client'

export type SubscriptionRecord = components['schemas']['modules_subscriptions_Record']
export type SubscriptionRules = components['schemas']['modules_subscriptionpolicy_Rules']
export type SubscriptionHistoryRun = components['schemas']['modules_subscriptions_HistoryRun']
export type SubscriptionRunRecord = components['schemas']['modules_subscriptions_RunRecord']
export type SubscriptionDecision = components['schemas']['modules_subscriptions_DecisionRecord']
export type CronPreviewResult = components['schemas']['platform_scheduling_PreviewResult']

export type SubscriptionUpsertInput =
  paths['/api/v1/subscriptions']['post']['requestBody']['content']['application/json']

export type CronPurpose =
  paths['/api/v1/scheduling/cron/preview']['post']['requestBody']['content']['application/json']['purpose']

export async function listSubscriptions(params?: {
  page?: number
  pageSize?: number
  q?: string
  status?: string
  view?: 'current' | 'history'
}): Promise<ListPage<SubscriptionRecord>> {
  const res = await openapiClient.GET('/api/v1/subscriptions', {
    params: {
      query: {
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 25,
        q: params?.q || undefined,
        status: params?.status || undefined,
        view: params?.view ?? 'current',
      },
    },
  })
  const data = unwrap(res)
  if (Array.isArray(data)) {
    return { items: data, total: data.length, page: params?.page ?? 1, pageSize: params?.pageSize ?? 25 }
  }
  if (!data) {
    return { items: [], total: 0, page: params?.page ?? 1, pageSize: params?.pageSize ?? 25 }
  }
  const items = (data.items ?? []) as SubscriptionRecord[]
  return {
    items,
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
  }
}

export async function createSubscription(input: SubscriptionUpsertInput): Promise<SubscriptionRecord> {
  const res = await openapiClient.POST('/api/v1/subscriptions', {
    params: { header: CSRF_HEADER },
    body: input,
  })
  return unwrap(res)
}

export async function updateSubscription(
  id: string,
  input: SubscriptionUpsertInput,
): Promise<SubscriptionRecord> {
  const res = await openapiClient.PUT('/api/v1/subscriptions/{id}', {
    params: { path: { id }, header: CSRF_HEADER },
    body: input,
  })
  return unwrap(res)
}

export async function deleteSubscription(id: string): Promise<{ deleted: boolean }> {
  const res = await openapiClient.DELETE('/api/v1/subscriptions/{id}', {
    params: { path: { id }, header: CSRF_HEADER },
  })
  const data = unwrap(res)
  return { deleted: Boolean(data?.deleted ?? true) }
}

export async function evaluateSubscription(id: string, preview: boolean): Promise<{ id: string }> {
  const res = await openapiClient.POST('/api/v1/subscriptions/{id}/evaluate', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { preview },
  })
  const data = unwrap(res)
  return { id: data.id }
}

export async function listSubscriptionHistory(
  id: string,
  params?: { page?: number; pageSize?: number },
): Promise<ListPage<SubscriptionHistoryRun>> {
  const res = await openapiClient.GET('/api/v1/subscriptions/{id}/history', {
    params: {
      path: { id },
      query: {
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 25,
      },
    },
  })
  const data = unwrap(res)
  if (Array.isArray(data)) {
    return { items: data, total: data.length, page: params?.page ?? 1, pageSize: params?.pageSize ?? 25 }
  }
  if (!data) {
    return { items: [], total: 0, page: params?.page ?? 1, pageSize: params?.pageSize ?? 25 }
  }
  return {
    items: (data.items ?? []) as SubscriptionHistoryRun[],
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
  }
}

export async function getSubscriptionRun(runId: string): Promise<SubscriptionRunRecord> {
  const res = await openapiClient.GET('/api/v1/subscription-runs/{id}', {
    params: { path: { id: runId } },
  })
  return unwrap(res)
}

export async function previewCron(
  expression: string,
  purpose: CronPurpose = 'subscription',
): Promise<CronPreviewResult> {
  const res = await openapiClient.POST('/api/v1/scheduling/cron/preview', {
    params: { header: CSRF_HEADER },
    body: { expression, purpose },
  })
  return unwrap(res)
}
