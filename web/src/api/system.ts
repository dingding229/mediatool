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

export interface DashboardSummary {
  pendingCandidates?: number
  failedJobs?: number
  activeAlerts?: number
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
