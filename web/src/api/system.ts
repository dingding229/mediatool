import { openapiClient, unwrap, type components, type paths } from './client'

export type BuildInfo = components['schemas']['platform_buildinfo_Info']
export type UpdateState = components['schemas']['modules_updatecheck_State']

export type DashboardSummaryPayload =
  paths['/api/v1/dashboard/summary']['get']['responses'][200]['content']['application/json']['data']
export type ReadinessPayload =
  paths['/api/v1/readiness']['get']['responses'][200]['content']['application/json']['data']
export type SystemRuntimePayload =
  paths['/api/v1/system/runtime']['get']['responses'][200]['content']['application/json']['data']
export type CatalogItem = components['schemas']['modules_catalog_Item']
export type SearchRunRecord = components['schemas']['modules_search_Run']

export type OnboardingStepKey = 'storage' | 'downloader' | 'tmdb' | 'sites' | 'classification'

export interface DashboardOnboardingStep {
  key: OnboardingStepKey
  done: boolean
}

export interface DashboardSummary {
  onboarding: {
    steps: DashboardOnboardingStep[]
    completed: number
    total: number
    complete: boolean
  }
  counts: {
    sites: number
    subscriptions: number
    downloads: number
    mediaFiles: number
    todaySearches: number
  }
  pending: {
    failedJobs: number
    candidates: number
    alerts: number
    pendingTransfers: number
    manualDownloads: number
  }
}

export interface ReadinessItem {
  key: string
  state: components['schemas']['modules_integrations_Readiness']['state']
  ready: boolean
  message?: string
  reason: string
  nextAction: string
  connectionId?: string
  lastCheckedAt?: string | null
}

export interface SystemRuntimeInfo {
  procAvailable: boolean
  loadAverage?: number[]
  load1?: number
  memoryUsedBytes?: number
  memoryTotalBytes?: number
  memoryAvailableBytes?: number
  diskAvailableBytes?: number
  diskTotalBytes?: number
  diskScope?: string
  uptimeSeconds?: number
  sampledAt: string
  scope: string
  timezone: string
}

export interface RecentMediaItem {
  id: string
  title: string
  year: string
  category?: string
  poster: string
  backdrop?: string
  overview: string
  resolution?: string
  mediaType: string
}

export interface HeroImageState {
  backgroundSrc?: string
  isBlurredPosterFallback: boolean
  posterSrc?: string
}

/**
 * Resolves Dashboard hero banner background & poster URLs with fallback:
 * 1. Backdrop if present and not failed;
 * 2. Poster (blurred & scaled) if backdrop absent/failed and poster available;
 * 3. Neither (caller renders gradient fallback).
 */
export function resolveHeroImages(
  item: Pick<RecentMediaItem, 'backdrop' | 'poster'> | undefined,
  failedUrls: ReadonlySet<string> = new Set(),
): HeroImageState {
  if (!item) {
    return { backgroundSrc: undefined, isBlurredPosterFallback: false, posterSrc: undefined }
  }
  const validBackdrop = item.backdrop && !failedUrls.has(item.backdrop) ? item.backdrop : undefined
  const validPoster = item.poster && !failedUrls.has(item.poster) ? item.poster : undefined
  if (validBackdrop) {
    return { backgroundSrc: validBackdrop, isBlurredPosterFallback: false, posterSrc: validPoster }
  }
  if (validPoster) {
    return { backgroundSrc: validPoster, isBlurredPosterFallback: true, posterSrc: validPoster }
  }
  return { backgroundSrc: undefined, isBlurredPosterFallback: false, posterSrc: undefined }
}

export interface RecentSearchItem {
  id: string
  keyword: string
  total: number
  state: SearchRunRecord['state']
  createdAt: string
}

export function mapDashboardSummary(payload: DashboardSummaryPayload): DashboardSummary {
  const rawSteps = payload.onboarding.steps ?? []
  return {
    onboarding: {
      steps: rawSteps.map((s) => ({
        key: s.key as OnboardingStepKey,
        done: Boolean(s.done),
      })),
      completed: payload.onboarding.completed,
      total: payload.onboarding.total,
      complete: payload.onboarding.complete,
    },
    counts: {
      sites: payload.counts.sites,
      subscriptions: payload.counts.subscriptions,
      downloads: payload.counts.downloads,
      mediaFiles: payload.counts.mediaFiles,
      todaySearches: payload.counts.todaySearches,
    },
    pending: {
      failedJobs: payload.pending.failedJobs,
      candidates: payload.pending.candidates,
      alerts: payload.pending.alerts,
      pendingTransfers: payload.pending.pendingTransfers,
      manualDownloads: payload.pending.manualDownloads,
    },
  }
}

export function mapReadiness(payload: ReadinessPayload): ReadinessItem[] {
  const componentsMap = payload.components ?? {}
  return Object.entries(componentsMap).map(([key, item]) => ({
    key,
    state: item.state,
    ready: item.state === 'ready',
    message: item.message,
    reason: item.reason,
    nextAction: item.nextAction,
    connectionId: item.connectionId,
    lastCheckedAt: item.lastCheckedAt,
  }))
}

export function mapSystemRuntime(payload: SystemRuntimePayload): SystemRuntimeInfo {
  const srv = payload.server
  const loadAverage = Array.isArray(srv.loadAverage) ? srv.loadAverage : undefined
  return {
    procAvailable: Boolean(srv.procAvailable),
    loadAverage,
    load1: loadAverage && loadAverage.length > 0 ? loadAverage[0] : undefined,
    memoryUsedBytes: typeof srv.memoryUsed === 'number' ? srv.memoryUsed : undefined,
    memoryTotalBytes: typeof srv.memoryTotal === 'number' ? srv.memoryTotal : undefined,
    memoryAvailableBytes: typeof srv.memoryAvailable === 'number' ? srv.memoryAvailable : undefined,
    diskAvailableBytes: typeof srv.diskAvailable === 'number' ? srv.diskAvailable : undefined,
    diskTotalBytes: typeof srv.diskTotal === 'number' ? srv.diskTotal : undefined,
    diskScope: typeof srv.diskScope === 'string' ? srv.diskScope : undefined,
    uptimeSeconds: typeof srv.uptimeSeconds === 'number' ? srv.uptimeSeconds : undefined,
    sampledAt: srv.sampledAt,
    scope: srv.scope,
    timezone: srv.timezone,
  }
}

export function mapRecentMedia(item: CatalogItem): RecentMediaItem {
  return {
    id: item.id,
    title: item.title,
    year: item.year,
    category: item.category,
    poster: item.poster,
    backdrop: item.backdrop || undefined,
    overview: item.overview,
    resolution: item.resolution,
    mediaType: item.mediaType,
  }
}

export function mapRecentSearch(run: SearchRunRecord): RecentSearchItem {
  return {
    id: run.id,
    keyword: run.keyword,
    total: run.total,
    state: run.state,
    createdAt: run.createdAt,
  }
}

export async function getBuildInfo(): Promise<BuildInfo> {
  const res = await openapiClient.GET('/api/v1/system/version')
  return unwrap(res)
}

export async function getUpdateState(): Promise<UpdateState> {
  const res = await openapiClient.GET('/api/v1/system/updates')
  return unwrap(res)
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  const res = await openapiClient.GET('/api/v1/dashboard/summary')
  return mapDashboardSummary(unwrap(res))
}

export async function getReadiness(): Promise<ReadinessItem[]> {
  const res = await openapiClient.GET('/api/v1/readiness')
  return mapReadiness(unwrap(res))
}

export async function getSystemRuntime(): Promise<SystemRuntimeInfo> {
  const res = await openapiClient.GET('/api/v1/system/runtime')
  return mapSystemRuntime(unwrap(res))
}

export async function getRecentMedia(): Promise<RecentMediaItem[]> {
  const res = await openapiClient.GET('/api/v1/media/library', {
    params: {
      query: {
        source: 'managed',
        page: 1,
        pageSize: 6,
      },
    },
  })
  const page = unwrap(res)
  return (page.items ?? []).map(mapRecentMedia)
}

export async function getRecentSearches(): Promise<RecentSearchItem[]> {
  const res = await openapiClient.GET('/api/v1/search')
  const runs = unwrap(res) ?? []
  return runs.slice(0, 6).map(mapRecentSearch)
}
