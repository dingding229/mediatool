import { request } from './client'

export interface BuildInfo {
  version: string
  commit: string
  buildTime: string
  schema: number
  minimumSchema: number
  pluginPin: string
}

export interface ReleaseInfo {
  version: string
  commit: string
  digest: string
  tag: string
  url: string
  publishedAt: string
}

export interface UpdateState {
  enabled: boolean
  hasUpdate: boolean
  intervalHours: number
  current: BuildInfo
  result?: {
    checkedAt: string
    status: string
    latest: ReleaseInfo | null
  }
}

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
  id?: string
  key?: string
  kind?: string
  name?: string
  label?: string
  ready?: boolean
  state?: string
  message?: string
  reason?: string
}

export interface SystemRuntimeInfo {
  cpuPercent?: number
  load1?: number
  memoryUsedBytes?: number
  memoryTotalBytes?: number
  diskFreeBytes?: number
  uptimeSeconds?: number
  sampledAt?: string
}

export interface RecentMediaItem {
  id: string
  title: string
  originalTitle?: string
  year?: number
  categoryName?: string
  posterPath?: string
  backdropPath?: string
  overview?: string
  rating?: number
  resolution?: string
}

export interface RecentSearchItem {
  id: string
  query: string
  totalResults?: number
  createdAt?: string
}

export function getBuildInfo(): Promise<BuildInfo> {
  return request<BuildInfo>('/system/version')
}

export function getUpdateState(): Promise<UpdateState> {
  return request<UpdateState>('/system/updates')
}

export function getDashboardSummary(): Promise<DashboardSummary> {
  return request<DashboardSummary>('/dashboard/summary')
}

export async function getReadiness(): Promise<ReadinessItem[]> {
  const data = await request<ReadinessItem[] | { items?: ReadinessItem[]; dependencies?: ReadinessItem[] }>('/readiness')
  if (Array.isArray(data)) return data
  return data?.items ?? data?.dependencies ?? []
}

export function getSystemRuntime(): Promise<SystemRuntimeInfo> {
  return request<SystemRuntimeInfo>('/system/runtime')
}

export async function getRecentMedia(): Promise<RecentMediaItem[]> {
  const data = await request<{ items?: RecentMediaItem[] } | RecentMediaItem[]>(
    '/media/library?source=managed&page=1&pageSize=6',
  )
  if (Array.isArray(data)) return data
  return data?.items ?? []
}

export async function getRecentSearches(): Promise<RecentSearchItem[]> {
  const data = await request<{ items?: RecentSearchItem[] } | RecentSearchItem[]>('/search?limit=6')
  if (Array.isArray(data)) return data
  return data?.items ?? []
}
