import { APIError, CSRF_HEADER, openapiClient, unwrap, type components, type paths } from './client'

export type SearchRun = components['schemas']['modules_search_Run']
export type SearchResource = components['schemas']['modules_search_Resource']
export type SearchSiteResult = components['schemas']['modules_search_SiteResult']
export type MetadataItem = components['schemas']['modules_metadata_Item']
export type DiscoverySourcePage = components['schemas']['modules_catalog_SourcePage']
export type DiscoverySourceCard = components['schemas']['modules_catalog_SourceCard']

export type SearchRunQuery =
  NonNullable<paths['/api/v1/search/{id}']['get']['parameters']['query']>

export type StartSearchInput =
  paths['/api/v1/search']['post']['requestBody']['content']['application/json']

export type SearchMediaResult = {
  items: MetadataItem[]
  cached: boolean
  cacheSeconds: number
}

export interface SearchSubmitFailure {
  unknownOutcome: boolean
  title: string
  description: string
}

/**
 * Classifies a search submission error (S1-05 / S1-15).
 * 5xx or network failure => unknownOutcome=true so the UI unlocks the button immediately
 * and offers a direct "核对搜索历史" link instead of locking the page.
 */
export function classifySearchSubmitError(err: unknown): SearchSubmitFailure {
  if (err instanceof APIError) {
    if (err.status >= 500 || err.status === 0 || err.code === 'invalid_response') {
      return {
        unknownOutcome: true,
        title: '请求结果未知',
        description: '服务端响应异常，搜索可能已创建。按钮已恢复可用，请先核对搜索历史再决定是否重试。',
      }
    }
    return {
      unknownOutcome: false,
      title: '搜索请求未受理',
      description: err.message || '请检查搜索关键词或站点配置后重试。',
    }
  }
  return {
    unknownOutcome: true,
    title: '请求结果未知',
    description: '网络连接中断或请求超时，搜索可能已提交。按钮已恢复可用，请先核对搜索历史。',
  }
}

export async function listSearchRuns(): Promise<SearchRun[]> {
  const res = await openapiClient.GET('/api/v1/search')
  return unwrap(res) ?? []
}

export async function startSearchRun(input: StartSearchInput): Promise<{ id: string; cached: boolean }> {
  const res = await openapiClient.POST('/api/v1/search', {
    params: { header: CSRF_HEADER },
    body: input,
  })
  const data = unwrap(res)
  return {
    id: data.id,
    cached: Boolean(data.cached),
  }
}

export async function getSearchRun(id: string, query?: SearchRunQuery): Promise<SearchRun> {
  const res = await openapiClient.GET('/api/v1/search/{id}', {
    params: {
      path: { id },
      query,
    },
  })
  return unwrap(res)
}

export async function searchTmdbMedia(params: {
  q: string
  mediaType?: 'auto' | 'movie' | 'series'
  year?: string
  refresh?: boolean
}): Promise<SearchMediaResult> {
  const res = await openapiClient.GET('/api/v1/search/media', {
    params: {
      query: {
        q: params.q,
        mediaType: params.mediaType ?? 'auto',
        year: params.year?.trim() || undefined,
        refresh: params.refresh ? 'true' : undefined,
      },
    },
  })
  const data = unwrap(res)
  if (Array.isArray(data)) {
    return { items: data, cached: false, cacheSeconds: 0 }
  }
  if (!data) {
    return { items: [], cached: false, cacheSeconds: 0 }
  }
  return {
    items: data.items ?? [],
    cached: Boolean(data.cached),
    cacheSeconds: data.cacheSeconds ?? 0,
  }
}

export async function updateSearchRunMedia(
  runId: string,
  media: { id: number; mediaType: string },
): Promise<MetadataItem> {
  const res = await openapiClient.POST('/api/v1/search/{id}/media', {
    params: { path: { id: runId }, header: CSRF_HEADER },
    body: media,
  })
  return unwrap(res)
}

export async function listDiscoverySources(
  kind: 'discover.source' | 'recommend.source',
): Promise<DiscoverySourcePage> {
  const res = await openapiClient.GET('/api/v1/media/library/sources', {
    params: { query: { kind } },
  })
  return unwrap(res)
}

export function parseRunMedia(raw: unknown): MetadataItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'number' || r.id <= 0 || typeof r.title !== 'string') return null
  return {
    id: r.id,
    title: r.title,
    originalTitle: typeof r.originalTitle === 'string' ? r.originalTitle : '',
    mediaType: typeof r.mediaType === 'string' ? r.mediaType : 'movie',
    year: typeof r.year === 'string' ? r.year : String(r.year ?? ''),
    overview: typeof r.overview === 'string' ? r.overview : '',
    posterPath: typeof r.posterPath === 'string' ? r.posterPath : '',
  }
}
