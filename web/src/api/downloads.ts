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

export async function cleanupDownloadTask(
  id: string,
  input: { confirm: boolean; hrSatisfied?: boolean },
): Promise<{ queued: boolean }> {
  const res = await openapiClient.POST('/api/v1/downloads/{id}/cleanup', {
    params: { path: { id }, header: CSRF_HEADER },
    body: input,
  })
  const data = unwrap(res)
  return { queued: Boolean(data.queued) }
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
