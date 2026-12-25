import { APIError, CSRF_HEADER, openapiClient, unwrap, type components, type ListPage, type paths } from './client'

export type LibraryCandidate = components['schemas']['modules_library_Candidate']
export type LibraryHistoryEntry = components['schemas']['modules_library_HistoryEntry']
export type LibraryScan = components['schemas']['modules_library_Scan']
export type LibraryConfirmation = components['schemas']['modules_library_Confirmation']
export type LibraryRecognition = components['schemas']['modules_library_Recognition']

export type ScanScheduleItem = NonNullable<
  paths['/api/v1/library/scan-schedules']['get']['responses']['200']['content']['application/json']['data']
>[number]

export interface BatchConfirmPlan {
  readyItems: Array<{ id: string; confirmation: LibraryConfirmation }>
  missingIds: string[]
  /** Series whose file name gave no explicit season/episode; never guessed. */
  missingEpisodeIds: string[]
  canSubmit: boolean
  blockedReason: string
}

/**
 * Builds batch-confirm payloads strictly from each candidate's recognized TMDB
 * identity (never hardcoding tmdbId=0). Disables submission if any selected
 * candidate lacks a valid recognized identity. For series the recognized
 * season/episodes are kept as is (season 0 = specials). The parser reports
 * season 0 both for S00 and for "no season found", so only an explicit episode
 * list proves the season was read from the name.
 */
export function buildBatchConfirmPlan(
  selectedCandidates: LibraryCandidate[],
  recognizedById: Record<string, LibraryRecognition | undefined>,
): BatchConfirmPlan {
  const readyItems: Array<{ id: string; confirmation: LibraryConfirmation }> = []
  const missingIds: string[] = []
  const missingEpisodeIds: string[] = []
  for (const c of selectedCandidates) {
    const rec = recognizedById[c.id]
    const match = rec?.selected ?? rec?.matches?.[0]
    if (!match || typeof match.id !== 'number' || match.id <= 0) {
      missingIds.push(c.id)
      continue
    }
    const isSeries = match.mediaType === 'series'
    const numbering = recognizedNumbering(rec)
    if (isSeries && !numbering) {
      missingEpisodeIds.push(c.id)
      continue
    }
    const season = isSeries && numbering ? numbering.season : 0
    const episodes = isSeries && numbering ? numbering.episodes : []
    readyItems.push({
      id: c.id,
      confirmation: {
        revision: c.revision,
        tmdbId: match.id,
        mediaType: isSeries ? 'series' : 'movie',
        season,
        episodes,
        fileDigest: rec?.fileDigest || undefined,
        migrateOutputs: false,
      },
    })
  }
  const reasons: string[] = []
  if (missingIds.length > 0) {
    reasons.push(
      `有 ${missingIds.length} 项候选尚未识别出有效 TMDB 身份，请先点击「重新识别」或逐项「修正并确认」后再批量入库`,
    )
  }
  if (missingEpisodeIds.length > 0) {
    reasons.push(`有 ${missingEpisodeIds.length} 项剧集未识别出明确季集，请逐项「修正并确认」填写季数和集数`)
  }
  return {
    readyItems,
    missingIds,
    missingEpisodeIds,
    canSubmit: readyItems.length > 0 && reasons.length === 0,
    blockedReason: reasons.join('；'),
  }
}

/** Season/episodes explicitly read from the file name, or null when unknown. */
export function recognizedNumbering(
  rec: LibraryRecognition | undefined,
): { season: number; episodes: number[] } | null {
  const season = rec?.hint?.season
  const episodes = (rec?.hint?.episodes ?? []).filter((n) => Number.isInteger(n) && n > 0)
  if (episodes.length === 0 || typeof season !== 'number' || !Number.isInteger(season) || season < 0) return null
  return { season, episodes }
}

/** Parses the season/episode inputs; anything unclear is an error, never a default. */
export function parseSeriesNumbering(seasonText: string, episodesText: string): { season: number; episodes: number[] } {
  const seasonValue = seasonText.trim()
  if (!/^\d{1,3}$/.test(seasonValue)) {
    throw new Error('请填写季数（0 表示特别篇，最大 999）')
  }
  const tokens = episodesText.split(/[,，\s]+/).filter(Boolean)
  if (tokens.length === 0) {
    throw new Error('请填写至少一个集数（如 1 或 1,2）')
  }
  const episodes = tokens.map((t) => (/^\d{1,4}$/.test(t) ? Number(t) : 0))
  if (episodes.some((n) => n < 1)) {
    throw new Error('集数只能是 1 到 9999 的数字，用逗号分隔（如 1,2）')
  }
  return { season: Number(seasonValue), episodes: Array.from(new Set(episodes)).sort((a, b) => a - b) }
}

type Assets200Data =
  paths['/api/v1/media/assets']['get']['responses'][200]['content']['application/json']['data']
export type MediaAssetRow = NonNullable<
  Extract<Assets200Data, { items: unknown }>['items']
>[number]

export interface ScanSubmitFailure {
  unknownOutcome: boolean
  title: string
  description: string
}

/**
 * Classifies scan submission failures (S1-04):
 * 5xx, network errors, or missing scan id receipt => unknownOutcome=true so the form
 * remains immediately usable with a direct "核对扫描记录" entry (zero storage locks).
 */
export function classifyScanSubmitError(err: unknown): ScanSubmitFailure {
  if (err instanceof APIError) {
    if (err.status >= 500 || err.status === 0 || err.code === 'invalid_response') {
      return {
        unknownOutcome: true,
        title: '扫描请求结果未知',
        description: '服务端响应异常，扫描可能已创建。表单已保持可用，请先核对扫描记录。',
      }
    }
    return {
      unknownOutcome: false,
      title: '扫描请求未受理',
      description: err.message || '请检查扫描目录路径后重试。',
    }
  }
  return {
    unknownOutcome: true,
    title: '扫描请求结果未知',
    description: '网络连接中断或未收到扫描编号回执，请核对扫描记录或重新发起。',
  }
}

export async function listCandidates(params?: {
  page?: number
  pageSize?: number
  state?: string
}): Promise<ListPage<LibraryCandidate>> {
  const res = await openapiClient.GET('/api/v1/library/candidates', {
    params: {
      query: {
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 25,
        state: params?.state || undefined,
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
    items: data.items ?? [],
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
  }
}

export async function confirmCandidate(
  id: string,
  body: LibraryConfirmation,
): Promise<{ assetId: string }> {
  const res = await openapiClient.POST('/api/v1/library/candidates/{id}/confirm', {
    params: { path: { id }, header: CSRF_HEADER },
    body,
  })
  const data = unwrap(res)
  return { assetId: data.assetId }
}

export async function batchConfirmCandidates(
  items: Array<{ id: string; confirmation: LibraryConfirmation }>,
): Promise<Array<{ id: string; assetId: string; succeeded: boolean; message: string }>> {
  const res = await openapiClient.POST('/api/v1/library/candidates/batch-confirm', {
    params: { header: CSRF_HEADER },
    body: { items },
  })
  return unwrap(res) ?? []
}

export async function listMediaAssets(params?: {
  page?: number
  pageSize?: number
}): Promise<ListPage<MediaAssetRow>> {
  const res = await openapiClient.GET('/api/v1/media/assets', {
    params: {
      query: {
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 25,
      },
    },
  })
  const data = unwrap(res)
  if (Array.isArray(data)) {
    return {
      items: data as unknown as MediaAssetRow[],
      total: data.length,
      page: params?.page ?? 1,
      pageSize: params?.pageSize ?? 25,
    }
  }
  if (!data) {
    return { items: [], total: 0, page: params?.page ?? 1, pageSize: params?.pageSize ?? 25 }
  }
  return {
    items: data.items ?? [],
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
  }
}

export async function listLibraryActivity(params?: {
  page?: number
  pageSize?: number
  kind?: string
  state?: string
  q?: string
}): Promise<ListPage<LibraryHistoryEntry>> {
  const res = await openapiClient.GET('/api/v1/library/activity', {
    params: {
      query: {
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 25,
        kind: params?.kind || undefined,
        state: params?.state || undefined,
        q: params?.q?.trim() || undefined,
      },
    },
  })
  const data = unwrap(res)
  return {
    items: data.items ?? [],
    total: data.total,
    page: params?.page ?? 1,
    pageSize: params?.pageSize ?? 25,
  }
}

export async function listLibraryScans(params?: {
  page?: number
  pageSize?: number
}): Promise<ListPage<LibraryScan>> {
  const res = await openapiClient.GET('/api/v1/library/scans', {
    params: {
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
    items: (data.items ?? []) as LibraryScan[],
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
  }
}

export async function startLibraryScan(root: string): Promise<{ id: string }> {
  const res = await openapiClient.POST('/api/v1/library/scans', {
    params: { header: CSRF_HEADER },
    body: { root: root.trim() },
  })
  const data = unwrap(res)
  if (!data?.id) {
    throw new APIError(500, 'invalid_response', '未收到扫描编号回执')
  }
  return { id: data.id }
}

export async function recognizeCandidate(id: string): Promise<LibraryRecognition> {
  const res = await openapiClient.POST('/api/v1/library/candidates/{id}/recognize', {
    params: { path: { id }, header: CSRF_HEADER },
    body: {},
  })
  return unwrap(res)
}

export async function listScanSchedules(): Promise<ScanScheduleItem[]> {
  const res = await openapiClient.GET('/api/v1/library/scan-schedules')
  return unwrap(res) ?? []
}

export type ScanScheduleInput =
  paths['/api/v1/library/scan-schedules']['post']['requestBody']['content']['application/json']

/** Full payload for updating an existing plan; the server requires id + revision and an unchanged root. */
export function scheduleUpdateInput(
  item: ScanScheduleItem,
  changes: Partial<Pick<ScanScheduleItem, 'cron' | 'enabled' | 'watchChanges'>>,
): ScanScheduleInput {
  return {
    id: item.id,
    revision: item.revision,
    root: item.root,
    cron: changes.cron ?? item.cron,
    enabled: changes.enabled ?? item.enabled,
    watchChanges: changes.watchChanges ?? item.watchChanges,
  }
}

const WATCH_STATE_LABELS: Record<string, string> = {
  waiting: '等待连接',
  connecting: '连接中',
  connected: '监听中',
  unsupported: '当前 CloudDrive2 不支持',
  unavailable: '已中断，将自动重连',
}

export function formatWatchState(item: Pick<ScanScheduleItem, 'enabled' | 'watchChanges' | 'watchState'>): string {
  if (!item.watchChanges) return '未开启'
  if (!item.enabled) return '计划停用，未监听'
  return WATCH_STATE_LABELS[item.watchState] ?? '等待连接'
}

export async function saveScanSchedule(
  body: ScanScheduleInput,
) {
  const res = await openapiClient.POST('/api/v1/library/scan-schedules', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function controlLibraryScan(id: string, action: 'pause' | 'resume' | 'cancel') {
  const res = await openapiClient.POST('/api/v1/library/scans/{id}/{action}', {
    params: { path: { id, action }, header: CSRF_HEADER },
    body: {},
  })
  return unwrap(res)
}

export async function rotateAssetGrant(id: string) {
  const res = await openapiClient.POST('/api/v1/media/assets/{id}/grant/rotate', {
    params: { path: { id }, header: CSRF_HEADER },
    body: {},
  })
  return unwrap(res)
}

export async function revokeAssetGrant(id: string) {
  const res = await openapiClient.POST('/api/v1/media/assets/{id}/grant/revoke', {
    params: { path: { id }, header: CSRF_HEADER },
    body: {},
  })
  return unwrap(res)
}

export async function retryArtifactRepair(id: string) {
  const res = await openapiClient.POST('/api/v1/library/artifact-repairs/{id}/retry', {
    params: { path: { id }, header: CSRF_HEADER },
    body: {},
  })
  return unwrap(res)
}

export async function removeLibraryActivity(items: Array<{ id: string; kind: string; updatedAt: string }>) {
  const res = await openapiClient.POST('/api/v1/library/activity/remove', {
    params: { header: CSRF_HEADER },
    body: { confirm: true, items },
  })
  return unwrap(res)
}

export type HistoryActionType =
  | 'retryOutput'
  | 'reconcileFile'
  | 'reconcileBatch'
  | 'reconcileCleanup'
  | 'resumeStrmRepair'
  | 'resumeScan'
  | 'rescan'
  | 'openUploads'

const HISTORY_ACTIONS: Record<string, { type: HistoryActionType; label: string }> = {
  // Pending outputs are picked up by the background recovery on their own.
  'output:conflict': { type: 'retryOutput', label: '重试修复' },
  'file:needs_reconcile': { type: 'reconcileFile', label: '核对结果' },
  'batch:needs_reconcile': { type: 'reconcileBatch', label: '核对结果' },
  'cleanup:uncertain': { type: 'reconcileCleanup', label: '核对结果' },
  'strmRepair:needs_reconcile': { type: 'resumeStrmRepair', label: '继续修复' },
  'scan:paused': { type: 'resumeScan', label: '恢复扫描' },
  'scan:failed': { type: 'rescan', label: '重新扫描' },
  // Whether an upload may be retried, resumed or restarted is decided there.
  'transfer:failed': { type: 'openUploads', label: '前往上传任务' },
  'transfer:paused': { type: 'openUploads', label: '前往上传任务' },
  'transfer:uncertain': { type: 'openUploads', label: '前往上传任务' },
  'transfer:needs_output_reconciliation': { type: 'openUploads', label: '前往上传任务' },
}

/** The one operation that can move this history record forward, or null. */
export function historyAction(kind: string, state: string): { type: HistoryActionType; label: string } | null {
  return HISTORY_ACTIONS[`${kind}:${state}`] ?? null
}

/** Same rule as Engine.HideHistory: only ended file/batch/scan/transfer records can be removed. */
export function canRemoveHistory(kind: string, state: string): boolean {
  if (kind === 'transfer') return state === 'imported' || state === 'cancelled'
  if (kind !== 'file' && kind !== 'batch' && kind !== 'scan') return false
  return ['succeeded', 'cancelled', 'expired', 'partial', 'failed'].includes(state)
}
