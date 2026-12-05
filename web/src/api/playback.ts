import { APIError, CSRF_HEADER, openapiClient, unwrap, type components, type ListPage, type paths } from './client'

export type NativeManagementInfo = components['schemas']['platform_httpapi_nativeManagementInfo']
export type MediaUser = components['schemas']['modules_mediausers_User']
export type PlaybackSummary = components['schemas']['modules_playbackstats_Summary']
export type PlaybackEvent = components['schemas']['modules_playbackstats_Event']
export type PlayerAccessPolicy = components['schemas']['modules_playeraccess_Policy']
export type PlayerAccessObservation = components['schemas']['modules_playeraccess_Observation']
export type IpBlockPage = components['schemas']['platform_httpapi_ipBlockPage']
export type ProcessingSummary = components['schemas']['modules_mediaprobe_admin_Summary']
export type ProcessingPage = components['schemas']['modules_mediaprobe_admin_Page']
export type ApplicationSettingsRecord = components['schemas']['modules_settings_Record']

export type NativeLibraryMappingPage =
  components['schemas']['modules_mediausers_ManagementPage_httpapi.nativeLibraryMapping']
export type NativeActiveSession = components['schemas']['modules_nativeplayback_ActiveSession']
export type NativeActiveSessionsPage = components['schemas']['modules_nativeplayback_ActiveSessions']
export type IpBlockCheckResult = NonNullable<
  paths['/api/v1/player-access/ip-blocklist/check']['post']['responses']['200']['content']['application/json']['data']
>

export type UserUpsertInput =
  paths['/api/v1/media-server/users']['post']['requestBody']['content']['application/json']

export type UaMatchType = 'exact' | 'prefix' | 'contains'

export interface AddressDisplayInfo {
  statusLabel: string
  statusVariant: 'success' | 'warning' | 'destructive' | 'secondary'
  sourceLabel: string
  hint: string
  missingPublicUrl: boolean
  invalidFallback: boolean
}

/**
 * Maps `addressStatus` & `addressSource` from GET /api/v1/media-server/native/settings (S1-17)
 * into user-facing Chinese labels without exposing raw internal codes in primary UI text.
 */
export function describePlaybackAddress(info: Pick<
  NativeManagementInfo,
  'addressStatus' | 'addressSource' | 'addressWarning' | 'publicUrl'
>): AddressDisplayInfo {
  const status = (info.addressStatus || '').trim().toLowerCase()
  const source = (info.addressSource || '').trim().toLowerCase()

  const sourceLabel =
    source === 'env' || source === 'environment'
      ? '环境变量配置'
      : source === 'settings' || source === 'database' || source === 'app_settings'
        ? '后台系统设置'
        : source === 'default' || !source
          ? '默认本地监听'
          : '系统运行配置'

  const restartHint =
    source === 'env' || source === 'environment'
      ? '当前地址来自容器环境变量，修改环境变量后需重新部署或重启容器生效。'
      : '可在「设置 › 通用与访问」中在线修改并立即生效，无需重启服务。'

  if (status === 'missing_public_url' || !info.publicUrl) {
    return {
      statusLabel: '未配置公网地址',
      statusVariant: 'warning',
      sourceLabel,
      hint: '尚未配置对外播放访问地址，播放器在局域网外可能无法连接。' + restartHint,
      missingPublicUrl: true,
      invalidFallback: false,
    }
  }

  if (status === 'invalid_fallback' || status === 'invalid' || Boolean(info.addressWarning)) {
    return {
      statusLabel: '配置异常，已回退默认地址',
      statusVariant: 'destructive',
      sourceLabel,
      hint: info.addressWarning || '当前填写的访问地址格式无效，系统已自动回退到默认地址，请前往通用与访问设置修正。',
      missingPublicUrl: false,
      invalidFallback: true,
    }
  }

  return {
    statusLabel: '公网地址已就绪',
    statusVariant: 'success',
    sourceLabel,
    hint: restartHint,
    missingPublicUrl: false,
    invalidFallback: false,
  }
}

export async function getNativeSettings(): Promise<NativeManagementInfo> {
  const res = await openapiClient.GET('/api/v1/media-server/native/settings')
  return unwrap(res)
}

export async function saveNativeSettings(input: {
  enabled?: boolean
  serverName?: string
  revision: number
}): Promise<NativeManagementInfo> {
  const res = await openapiClient.PUT('/api/v1/media-server/native/settings', {
    params: { header: CSRF_HEADER },
    body: input,
  })
  return unwrap(res) as NativeManagementInfo
}

export async function listLibraryMappings(page = 1, pageSize = 25): Promise<NativeLibraryMappingPage> {
  const res = await openapiClient.GET('/api/v1/media-server/native/library-mappings', {
    params: { query: { page, pageSize } },
  })
  return unwrap(res)
}

export async function listMediaUsers(page = 1, pageSize = 25): Promise<ListPage<MediaUser>> {
  const res = await openapiClient.GET('/api/v1/media-server/users', {
    params: { query: { page, pageSize } },
  })
  const data = unwrap(res)
  if (Array.isArray(data)) {
    return { items: data, total: data.length, page, pageSize }
  }
  if (!data) return { items: [], total: 0, page, pageSize }
  return {
    items: (data.items ?? []) as MediaUser[],
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
  }
}

export async function createMediaUser(body: UserUpsertInput): Promise<MediaUser> {
  const res = await openapiClient.POST('/api/v1/media-server/users', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function updateMediaUser(id: string, body: UserUpsertInput): Promise<MediaUser> {
  const res = await openapiClient.PUT('/api/v1/media-server/users/{id}', {
    params: { path: { id }, header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function deleteMediaUser(id: string, revision: number): Promise<{ done: boolean }> {
  const res = await openapiClient.DELETE('/api/v1/media-server/users/{id}', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { revision },
  })
  const data = unwrap(res)
  return { done: Boolean(data.done) }
}

export async function listNativeSessions(): Promise<NativeActiveSessionsPage> {
  const res = await openapiClient.GET('/api/v1/media-server/native/sessions')
  return unwrap(res)
}

export async function changeMediaUserPassword(
  id: string,
  body: { password: string; revision: number; mustChangePassword?: boolean },
) {
  const res = await openapiClient.POST('/api/v1/media-server/users/{id}/password', {
    params: { path: { id }, header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function revokeMediaUserSessions(id: string, revision: number) {
  const res = await openapiClient.POST('/api/v1/media-server/users/{id}/sessions/revoke', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { revision },
  })
  return unwrap(res)
}

export async function revokeMediaUserDevice(id: string, deviceId: string) {
  const res = await openapiClient.POST('/api/v1/media-server/users/{id}/devices/{deviceId}/revoke', {
    params: { path: { id, deviceId }, header: CSRF_HEADER },
  })
  return unwrap(res)
}

export async function updateIpBlockRule(
  id: string,
  body: { network: string; note?: string; revision: number; confirm?: boolean; confirmSelf?: boolean },
) {
  const res = await openapiClient.PUT('/api/v1/player-access/ip-blocklist/{id}', {
    params: { path: { id }, header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function checkIpBlockRule(body: {
  address?: string
  network?: string
  excludeId?: string
}): Promise<IpBlockCheckResult> {
  const res = await openapiClient.POST('/api/v1/player-access/ip-blocklist/check', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function retryNativeProbe(assetId: string) {
  const res = await openapiClient.POST('/api/v1/media-server/native/probe/{assetId}/retry', {
    params: { path: { assetId }, header: CSRF_HEADER },
  })
  return unwrap(res)
}

export async function refreshNativeTmdb(body: { type: string; tmdbId: number; season?: number | null }) {
  const res = await openapiClient.POST('/api/v1/media-server/native/tmdb/refresh', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function getPlaybackStatistics(days = 7): Promise<PlaybackSummary> {
  const res = await openapiClient.GET('/api/v1/media-server/playback-statistics', {
    params: { query: { days } },
  })
  return unwrap(res)
}

export async function listPlaybackEvents(days = 7, page = 1, pageSize = 25): Promise<ListPage<PlaybackEvent>> {
  const res = await openapiClient.GET('/api/v1/media-server/playback-events', {
    params: { query: { days, page, pageSize } },
  })
  const data = unwrap(res)
  return {
    items: data.items ?? [],
    total: data.total,
    page,
    pageSize,
  }
}

export async function getPlaybackIps(days = 7, page = 1, pageSize = 25) {
  const res = await openapiClient.GET('/api/v1/media-server/playback-ips', {
    params: { query: { days, page, pageSize } },
  })
  return unwrap(res)
}

export async function getPlayerAccessPolicy(): Promise<PlayerAccessPolicy> {
  const res = await openapiClient.GET('/api/v1/player-access/policy')
  return unwrap(res)
}

export type PlayerAccessActiveMode = 'whitelist' | 'blacklist'

export function normalizePlayerAccessMode(mode?: string | null): PlayerAccessActiveMode {
  if (mode === 'blacklist' || mode === 'blocklist') return 'blacklist'
  return 'whitelist'
}

export function buildPlayerAccessPolicyPayload(input: {
  enabled: boolean
  mode: string
  rules?: PlayerAccessPolicy['rules']
  blacklistRules?: PlayerAccessPolicy['blacklistRules']
  revision?: number
}): paths['/api/v1/player-access/policy']['put']['requestBody']['content']['application/json'] {
  const activeMode = normalizePlayerAccessMode(input.mode)
  return {
    enabled: input.enabled,
    mode: input.enabled ? activeMode : 'off',
    rules: input.rules ?? [],
    blacklistRules: input.blacklistRules ?? [],
    revision: input.revision && input.revision >= 1 ? input.revision : 1,
  }
}

export function formatPlayerAccessError(err: unknown): string {
  const code = err instanceof APIError ? err.code : ''
  const raw = err instanceof Error ? err.message : ''
  const trimmed = raw.trim()
  if (code === 'player_ua_conflict') {
    return '播放器准入策略已被其他会话修改，请刷新页面后重试'
  }
  if (code === 'player_ua_unavailable') {
    return '播放器准入策略服务暂不可用，请稍后重试'
  }
  if (trimmed && !/^invalid player UA policy$/i.test(trimmed)) {
    return trimmed
  }
  if (code === 'invalid_player_ua' || /^invalid player UA policy$/i.test(trimmed)) {
    return '播放器准入策略参数无效，请检查准入模式、规则内容（白名单模式至少需要一条启用规则）后重试'
  }
  return '保存播放器准入策略失败'
}

export async function savePlayerAccessPolicy(
  body: paths['/api/v1/player-access/policy']['put']['requestBody']['content']['application/json'],
): Promise<PlayerAccessPolicy> {
  const res = await openapiClient.PUT('/api/v1/player-access/policy', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function listPlayerObservations(page = 1, pageSize = 25): Promise<ListPage<PlayerAccessObservation>> {
  const res = await openapiClient.GET('/api/v1/player-access/observations', {
    params: { query: { page, pageSize } },
  })
  const data = unwrap(res)
  return {
    items: data.items ?? [],
    total: data.total,
    page,
    pageSize,
  }
}

export async function allowPlayerObservation(
  id: string,
  body: { matchType: UaMatchType; label?: string; userAgent?: string; revision: number; confirm?: boolean },
): Promise<PlayerAccessPolicy> {
  const res = await openapiClient.POST('/api/v1/player-access/observations/{id}/allow', {
    params: { path: { id }, header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function blockPlayerObservation(
  id: string,
  body: { matchType: UaMatchType; label?: string; userAgent?: string; revision: number; confirm?: boolean },
): Promise<PlayerAccessPolicy> {
  const res = await openapiClient.POST('/api/v1/player-access/observations/{id}/block', {
    params: { path: { id }, header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function listIpBlocklist(page = 1, pageSize = 25): Promise<IpBlockPage> {
  const res = await openapiClient.GET('/api/v1/player-access/ip-blocklist', {
    params: { query: { page, pageSize } },
  })
  return unwrap(res)
}

export async function addIpBlockRule(body: {
  network: string
  note?: string
  revision: number
  confirm?: boolean
  confirmSelf?: boolean
}): Promise<{ revision: number }> {
  const res = await openapiClient.POST('/api/v1/player-access/ip-blocklist', {
    params: { header: CSRF_HEADER },
    body,
  })
  const data = unwrap(res)
  return { revision: data.revision }
}

export async function deleteIpBlockRule(id: string, revision: number): Promise<void> {
  const res = await openapiClient.DELETE('/api/v1/player-access/ip-blocklist/{id}', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true, revision },
  })
  unwrap(res)
}

export async function getProcessingSummary(): Promise<ProcessingSummary> {
  const res = await openapiClient.GET('/api/v1/media-server/native/processing')
  return unwrap(res)
}

export async function listProcessingTasks(params?: { kind?: string; state?: string }): Promise<ProcessingPage> {
  const res = await openapiClient.GET('/api/v1/media-server/native/processing/tasks', {
    params: {
      query: {
        kind: params?.kind || undefined,
        state: params?.state || undefined,
      },
    },
  })
  return unwrap(res)
}

export async function retryProcessingTasks(body: {
  bulk?: boolean
  confirmed?: boolean
  id?: string
  kind?: string
  state?: string
}): Promise<components['schemas']['modules_mediaprobe_admin_Retried']> {
  const res = await openapiClient.POST('/api/v1/media-server/native/processing/retry', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function saveProcessingSettings(body: {
  enabled?: boolean
  probeEnabled?: boolean
  stillsEnabled?: boolean
  revision: number
}): Promise<components['schemas']['modules_mediaprobe_admin_Settings']> {
  const res = await openapiClient.PUT('/api/v1/media-server/native/processing/settings', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function getApplicationSettings(): Promise<ApplicationSettingsRecord> {
  const res = await openapiClient.GET('/api/v1/settings/application')
  return unwrap(res)
}

export async function savePlaybackRetentionDays(
  current: ApplicationSettingsRecord,
  playbackRetentionDays: number,
): Promise<ApplicationSettingsRecord> {
  const res = await openapiClient.PUT('/api/v1/settings/application', {
    params: { header: CSRF_HEADER },
    body: {
      revision: current.revision,
      value: {
        ...current.value,
        playbackRetentionDays,
      },
    },
  })
  return unwrap(res)
}

export async function listMediaUserDevices(id: string) {
  const res = await openapiClient.GET('/api/v1/media-server/users/{id}/devices', {
    params: { path: { id } },
  })
  return unwrap(res)
}

export async function listMediaUserHistory(id: string, page = 1, pageSize = 20) {
  const res = await openapiClient.GET('/api/v1/media-server/users/{id}/history', {
    params: { path: { id }, query: { page, pageSize } },
  })
  return unwrap(res)
}

export async function listPlayerAccessEvents(page = 1, pageSize = 25) {
  const res = await openapiClient.GET('/api/v1/player-access/events', {
    params: { query: { page, pageSize } },
  })
  return unwrap(res)
}

export async function triggerProcessingGc() {
  const res = await openapiClient.POST('/api/v1/media-server/native/processing/gc', {
    params: { header: CSRF_HEADER },
  })
  return unwrap(res)
}

export async function clearPlayerObservations(revision?: number) {
  const res = await openapiClient.POST('/api/v1/player-access/observations/clear', {
    params: { header: CSRF_HEADER },
    body: { confirm: true, revision },
  })
  return unwrap(res)
}
