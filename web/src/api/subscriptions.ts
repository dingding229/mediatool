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

export function parseKeywordList(raw: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of raw.split(/[,，\n]/)) {
    const trimmed = part.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

export function formatKeywordList(items?: string[] | null): string {
  return (items ?? []).filter(Boolean).join(', ')
}

export function parseEpisodeList(raw: string): { episodes: number[]; error: string | null } {
  const trimmed = raw.trim()
  if (!trimmed) return { episodes: [], error: null }
  const set = new Set<number>()
  for (const token of trimmed.split(/[,，\s]+/)) {
    if (!token) continue
    const rangeMatch = token.match(/^(\d+)-(\d+)$/)
    if (rangeMatch) {
      const start = Number.parseInt(rangeMatch[1], 10)
      const end = Number.parseInt(rangeMatch[2], 10)
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end > 9999 || start > end) {
        return { episodes: [], error: `集数区间无效：${token}` }
      }
      if (end - start + 1 > 2000) {
        return { episodes: [], error: '单次指定的集数过多（最多 2000 集）' }
      }
      for (let ep = start; ep <= end; ep++) set.add(ep)
      continue
    }
    if (!/^\d+$/.test(token)) {
      return { episodes: [], error: `集数格式无效：${token}（示例：1-6, 8）` }
    }
    const ep = Number.parseInt(token, 10)
    if (ep < 1 || ep > 9999) {
      return { episodes: [], error: `集数超出范围（1-9999）：${token}` }
    }
    set.add(ep)
  }
  const episodes = Array.from(set).sort((a, b) => a - b)
  if (episodes.length > 2000) {
    return { episodes: [], error: '总集数超过上限（2000）' }
  }
  return { episodes, error: null }
}

export function formatEpisodeList(episodes?: number[] | null): string {
  const sorted = Array.from(new Set((episodes ?? []).filter((n) => Number.isFinite(n) && n > 0))).sort((a, b) => a - b)
  if (sorted.length === 0) return ''
  const parts: string[] = []
  let start = sorted[0]
  let prev = sorted[0]
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i]
      continue
    }
    parts.push(start === prev ? String(start) : `${start}-${prev}`)
    start = sorted[i]
    prev = sorted[i]
  }
  parts.push(start === prev ? String(start) : `${start}-${prev}`)
  return parts.join(', ')
}

export interface SubscriptionFormDraft {
  tmdbId: number
  mediaType: 'movie' | 'series'
  titleFallback: string
  enabled: boolean
  source: string
  revision: number
  accountIds: string[]
  availableAccountCount: number
  keyword: string
  resolution: string
  freeOnly: boolean
  regexKeywords: boolean
  includeText: string
  excludeText: string
  season: number
  episodesText: string
  includeHistory: boolean
  releaseSource?: string
  codec?: string
  rejectHR?: boolean
}

export function buildSubscriptionUpsertInput(
  draft: SubscriptionFormDraft,
): { input: SubscriptionUpsertInput | null; error: string | null } {
  if (!Number.isFinite(draft.tmdbId) || draft.tmdbId <= 0) {
    return { input: null, error: '请先检索选择 TMDB 作品，或填写有效的 TMDB ID' }
  }
  if (draft.availableAccountCount > 0 && draft.accountIds.length === 0) {
    return { input: null, error: '请至少勾选 1 个已启用的 PT 站点' }
  }
  const episodesRes = draft.mediaType === 'series' ? parseEpisodeList(draft.episodesText) : { episodes: [], error: null }
  if (episodesRes.error) return { input: null, error: episodesRes.error }

  const input: SubscriptionUpsertInput = {
    tmdbId: draft.tmdbId,
    mediaType: draft.mediaType,
    enabled: draft.enabled,
    intervalMinutes: 30,
    source: draft.source || 'search',
    revision: draft.revision,
    rules: {
      accountIds: draft.accountIds,
      keyword: draft.keyword.trim() || draft.titleFallback.trim(),
      resolution: draft.resolution === 'any' ? '' : draft.resolution,
      freeOnly: draft.freeOnly,
      regexKeywords: draft.regexKeywords,
      include: parseKeywordList(draft.includeText),
      exclude: parseKeywordList(draft.excludeText),
      includeHistory: draft.includeHistory,
      ...(draft.releaseSource && draft.releaseSource !== 'any' ? { releaseSource: draft.releaseSource } : {}),
      ...(draft.codec && draft.codec !== 'any' ? { codec: draft.codec } : {}),
      ...(draft.rejectHR !== undefined ? { rejectHR: draft.rejectHR } : {}),
      minSize: 0,
      maxSize: 0,
      minSeeders: 0,
      season: draft.mediaType === 'series' ? Math.max(0, Number.isFinite(draft.season) ? draft.season : 1) : 0,
      episodes: episodesRes.episodes,
    },
  }
  return { input, error: null }
}
