import { CSRF_HEADER, openapiClient, unwrap, type components, type ListPage, type paths } from './client'

export type DownloadTask = components['schemas']['modules_acquisition_Task']
export type ManualDownloadTask = components['schemas']['modules_manualdownloads_Task']

type Transfers200Data =
  paths['/api/v1/transfers']['get']['responses'][200]['content']['application/json']['data']
export type TransferTask = NonNullable<
  Extract<Transfers200Data, { items: unknown }>['items']
>[number]

export type CreateDownloadInput =
  paths['/api/v1/downloads']['post']['requestBody']['content']['application/json']

export type TransferControlInput =
  paths['/api/v1/transfers/{id}/control']['post']['requestBody']['content']['application/json']

/**
 * Formats the TMDB identifier in the download confirmation dialog (S1-16).
 * Always renders the complete `TMDB <id>` label instead of a truncated `TMDB ` prefix.
 */
export function formatDownloadTmdbLabel(media: { id?: number | null } | null | undefined): string {
  if (!media || typeof media.id !== 'number' || media.id <= 0) {
    return 'TMDB 未指定'
  }
  return `TMDB ${media.id}`
}

/**
 * Formats list header total counts from backend `total` (S1-16), never `items.length`.
 */
export function formatBackendTotalLabel(total: number | undefined, loading?: boolean): string {
  if (loading && total === undefined) return '共 — 项'
  return `共 ${Math.max(0, total ?? 0)} 项`
}

export async function listDownloadTasks(params?: {
  page?: number
  pageSize?: number
}): Promise<ListPage<DownloadTask>> {
  const res = await openapiClient.GET('/api/v1/downloads', {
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
    items: (data.items ?? []) as DownloadTask[],
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
  }
}

export async function createDownloadTask(input: CreateDownloadInput): Promise<{ id: string }> {
  const res = await openapiClient.POST('/api/v1/downloads', {
    params: { header: CSRF_HEADER },
    body: input,
  })
  const data = unwrap(res)
  return { id: data.id }
}

export async function syncDownloads(): Promise<{ message: string }> {
  const res = await openapiClient.POST('/api/v1/downloads/sync', {
    params: { header: CSRF_HEADER },
  })
  const data = unwrap(res)
  return { message: data.message }
}

export interface DownloadCleanupEligibility {
  eligible: boolean
  isRetry: boolean
  needsReconcile: boolean
  reason: string
}

export function getDownloadCleanupEligibility(
  task: Pick<DownloadTask, 'state' | 'infoHash' | 'cleanupState'>,
): DownloadCleanupEligibility {
  const cs = task.cleanupState || 'disabled'
  if (cs === 'succeeded') {
    return { eligible: false, isRetry: false, needsReconcile: false, reason: '已完成本地文件与种子清理' }
  }
  if (cs === 'deleting') {
    return { eligible: false, isRetry: false, needsReconcile: true, reason: '正在执行清理，可核对外部状态' }
  }
  if (cs === 'uncertain') {
    return { eligible: false, isRetry: false, needsReconcile: true, reason: '清理结果不确定，请先核对清理状态' }
  }
  if (task.state !== 'imported') {
    return {
      eligible: false,
      isRetry: false,
      needsReconcile: false,
      reason: '仅已入库任务支持清理本地与种子（当前尚未入库）',
    }
  }
  if (!task.infoHash) {
    return {
      eligible: false,
      isRetry: false,
      needsReconcile: false,
      reason: '缺少种子 Hash，无法安全定位下载器任务',
    }
  }
  if (cs === 'pending') {
    return { eligible: false, isRetry: false, needsReconcile: false, reason: '已排队等待后台执行清理' }
  }
  return { eligible: true, isRetry: cs === 'blocked', needsReconcile: false, reason: '' }
}

export interface CleanupStatusDisplay {
  label: string
  variant: 'success' | 'warning' | 'destructive' | 'info' | 'secondary'
  detail: string
}

export function formatCleanupStatus(
  cleanupState: string | null | undefined,
  cleanupMessage: string | null | undefined,
): CleanupStatusDisplay | null {
  switch (cleanupState) {
    case 'pending':
      return {
        label: '清理排队中',
        variant: 'info',
        detail: cleanupMessage || '等待后台核对云端文件与 H&R 条件后执行清理',
      }
    case 'deleting':
      return {
        label: '清理执行中',
        variant: 'info',
        detail: cleanupMessage || '正在从下载器移除种子与本地文件',
      }
    case 'succeeded':
      return {
        label: '清理已完成',
        variant: 'success',
        detail: cleanupMessage || '本地文件与种子已清理，云端媒体与 STRM 保留',
      }
    case 'blocked':
      return {
        label: '清理被阻止',
        variant: 'destructive',
        detail: cleanupMessage || '未满足安全清理条件，请排查后重试',
      }
    case 'uncertain':
      return {
        label: '清理结果不确定',
        variant: 'warning',
        detail: cleanupMessage || '外部删除结果待核对，请点击「核对清理状态」',
      }
    default:
      return null
  }
}

export async function cleanupDownloadTask(
  id: string,
  input: { confirm: boolean; hrSatisfied: boolean },
): Promise<{ queued: boolean }> {
  const res = await openapiClient.POST('/api/v1/downloads/{id}/cleanup', {
    params: { path: { id }, header: CSRF_HEADER },
    body: input,
  })
  const data = unwrap(res)
  return { queued: Boolean(data.queued) }
}

export async function reconcileDownloadCleanup(id: string): Promise<{ state?: string; message?: string }> {
  const res = await openapiClient.POST('/api/v1/downloads/{id}/cleanup/reconcile', {
    params: { path: { id }, header: CSRF_HEADER },
  })
  const data = unwrap(res)
  return {
    state: typeof data === 'object' && data && 'state' in data ? String(data.state ?? '') : undefined,
    message: typeof data === 'object' && data && 'message' in data ? String(data.message ?? '') : undefined,
  }
}

export async function listTransferTasks(params?: {
  page?: number
  pageSize?: number
}): Promise<ListPage<TransferTask>> {
  const res = await openapiClient.GET('/api/v1/transfers', {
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
    items: (data.items ?? []) as TransferTask[],
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
  }
}

export async function controlTransferTask(
  id: string,
  input: TransferControlInput,
): Promise<{ accepted: boolean }> {
  const res = await openapiClient.POST('/api/v1/transfers/{id}/control', {
    params: { path: { id }, header: CSRF_HEADER },
    body: input,
  })
  const data = unwrap(res)
  return { accepted: Boolean(data.accepted) }
}

export async function resumeTransferImport(
  id: string,
  input: { controlRevision?: number; planDigest?: string },
): Promise<{ approved: boolean; uploadRestarted: boolean }> {
  const res = await openapiClient.POST('/api/v1/transfers/{id}/resume-import', {
    params: { path: { id }, header: CSRF_HEADER },
    body: input,
  })
  const data = unwrap(res)
  return {
    approved: Boolean(data.approved),
    uploadRestarted: Boolean(data.uploadRestarted),
  }
}

export async function listManualDownloads(params?: {
  page?: number
  pageSize?: number
}): Promise<ListPage<ManualDownloadTask>> {
  const res = await openapiClient.GET('/api/v1/downloads/manual', {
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
    items: (data.items ?? []) as ManualDownloadTask[],
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
  }
}

export async function createManualDownloadUrl(url: string): Promise<{ id: string }> {
  const res = await openapiClient.POST('/api/v1/downloads/manual', {
    params: { header: CSRF_HEADER },
    body: { url },
  })
  const data = unwrap(res)
  return { id: data.id }
}

export async function uploadManualTorrentFile(file: File): Promise<{ id: string }> {
  const fd = new FormData()
  fd.append('torrent', file, file.name)
  const resp = await fetch('/api/v1/downloads/manual', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { ...CSRF_HEADER },
    body: fd,
  })
  const json = (await resp.json().catch(() => ({}))) as { data?: { id?: string }; error?: { message?: string } }
  if (!resp.ok) {
    throw new Error(json.error?.message || `上传种子文件失败（HTTP ${resp.status}）`)
  }
  return { id: json.data?.id || '' }
}

export async function importManualDownload(
  id: string,
  body: { tmdbId: number; mediaType: 'movie' | 'series'; confirm?: boolean },
) {
  const res = await openapiClient.POST('/api/v1/downloads/manual/{id}/import', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { tmdbId: body.tmdbId, mediaType: body.mediaType, confirm: body.confirm ?? true },
  })
  return unwrap(res)
}

export async function retryManualDownload(
  id: string,
  input: { confirm: boolean; acceptDuplicateRisk?: boolean },
): Promise<{ queued: boolean }> {
  const res = await openapiClient.POST('/api/v1/downloads/manual/{id}/retry', {
    params: { path: { id }, header: CSRF_HEADER },
    body: input,
  })
  const data = unwrap(res)
  return { queued: Boolean(data.queued) }
}

export async function inspectManualDownload(id: string) {
  const res = await openapiClient.POST('/api/v1/downloads/manual/{id}/inspect', {
    params: { path: { id }, header: CSRF_HEADER },
    body: {},
  })
  return unwrap(res)
}

export async function getDownloadSourcePreview(id: string, searchRunId?: string): Promise<Record<string, unknown>> {
  const res = await openapiClient.GET('/api/v1/downloads/{id}/source-preview', {
    params: { path: { id }, query: searchRunId ? { searchRunId } : undefined },
  })
  const raw = unwrap(res)
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
}

export async function reconfirmDownloadSource(
  id: string,
  body: {
    confirmInitialIdentity?: boolean
    confirmSourceBinding?: boolean
    controlRevision?: number
    planDigest?: string
    searchRunId?: string
  },
) {
  const res = await openapiClient.POST('/api/v1/downloads/{id}/reconfirm-source', {
    params: { path: { id }, header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function retryPipelineItem(kind: 'downloads' | 'transfers', id: string) {
  const res = await openapiClient.POST('/api/v1/pipeline/{kind}/{id}/retry', {
    params: { path: { kind, id }, header: CSRF_HEADER },
  })
  return unwrap(res)
}

export async function getTransferOutputPreview(id: string): Promise<Record<string, unknown>> {
  const res = await openapiClient.GET('/api/v1/transfers/{id}/output-preview', {
    params: { path: { id } },
  })
  const raw = unwrap(res)
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
}
