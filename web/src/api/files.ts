import { CSRF_HEADER, openapiClient, unwrap, type components, type ListPage, type paths } from './client'

export type FileRoot = components['schemas']['modules_filemanager_Root']
export type FileOperationPlan = components['schemas']['modules_filemanager_Plan']
export type FileOperationResult = components['schemas']['modules_filemanager_Result']
export type FileManagerEntry = components['schemas']['modules_filemanager_File']
export type FileListResponse = NonNullable<
  paths['/api/v1/files']['get']['responses']['200']['content']['application/json']['data']
>

export type FilePreviewInput =
  paths['/api/v1/files/preview']['post']['requestBody']['content']['application/json']

export type StrmPreviewResult =
  paths['/api/v1/strm/preview']['post']['responses'][200]['content']['application/json']['data']

export type PlaybackPreflightResult =
  paths['/api/v1/diagnostics/playback/preflight']['get']['responses'][200]['content']['application/json']['data']

export interface FileEntry {
  id: string
  name: string
  path: string
  isDir: boolean
  size: number
  modifiedAt?: string
}

/**
 * Normalizes a browse path to backend filemanager.Relative() contract:
 * root is empty string '' (never leading '/'), subpaths have no leading/trailing '/'.
 */
export function normalizeRelativeBrowsePath(raw?: string): string {
  const trimmed = (raw ?? '').trim()
  if (!trimmed || trimmed === '/' || trimmed === '.') return ''
  return trimmed.replace(/^\/+/, '').replace(/\/+$/, '')
}

function safeModifiedIso(raw?: number): string | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return undefined
  const ms = raw >= 1e16 ? Math.floor(raw / 1e6) : raw >= 1e12 ? raw : raw * 1000
  const d = new Date(ms)
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString()
}

export function mapFileEntry(raw: FileManagerEntry): FileEntry {
  return {
    id: raw.id || raw.path || raw.name,
    name: raw.name,
    path: normalizeRelativeBrowsePath(raw.path),
    isDir: Boolean(raw.directory),
    size: typeof raw.size === 'number' ? raw.size : 0,
    modifiedAt: safeModifiedIso(raw.modified),
  }
}

export async function listFileRoots(): Promise<FileRoot[]> {
  const res = await openapiClient.GET('/api/v1/files/roots')
  return unwrap(res) ?? []
}

export async function listFiles(params: {
  connectionId?: string
  path?: string
  page?: number
  pageSize?: number
}): Promise<ListPage<FileEntry> & { currentPath: string }> {
  const relPath = normalizeRelativeBrowsePath(params.path)
  const res = await openapiClient.GET('/api/v1/files', {
    params: {
      query: {
        connectionId: params.connectionId || undefined,
        path: relPath || undefined,
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 50,
      },
    },
  })
  const data = unwrap(res)
  const rawItems = data.items ?? []
  const items = rawItems.map(mapFileEntry)
  const total = typeof data.total === 'number' ? data.total : items.length
  const pageSize = typeof data.limit === 'number' && data.limit > 0 ? data.limit : params.pageSize ?? 50
  const offset = typeof data.offset === 'number' && data.offset >= 0 ? data.offset : 0
  const currentPath = normalizeRelativeBrowsePath(data.path)
  return {
    items,
    total,
    page: Math.floor(offset / pageSize) + 1,
    pageSize,
    currentPath,
  }
}

export async function previewFileOperation(body: FilePreviewInput): Promise<FileOperationPlan> {
  const res = await openapiClient.POST('/api/v1/files/preview', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function executeFileOperation(
  operationId: string,
  digest: string,
): Promise<FileOperationResult> {
  const res = await openapiClient.POST('/api/v1/files/operations/{id}/execute', {
    params: { path: { id: operationId }, header: CSRF_HEADER },
    body: { confirm: true, digest },
  })
  return unwrap(res)
}

export async function previewStrm(input: {
  path?: string
  assetId?: string
  pickCode?: string
}): Promise<StrmPreviewResult> {
  const res = await openapiClient.POST('/api/v1/strm/preview', {
    params: { header: CSRF_HEADER },
    body: input,
  })
  return unwrap(res)
}

export async function getPlaybackPreflight(): Promise<PlaybackPreflightResult> {
  const res = await openapiClient.GET('/api/v1/diagnostics/playback/preflight')
  return unwrap(res)
}

export type FileBatchPreviewInput =
  paths['/api/v1/files/batches/preview']['post']['requestBody']['content']['application/json']
export type FileBatchRecord =
  paths['/api/v1/files/batches/preview']['post']['responses'][200]['content']['application/json']['data']
export type FileIdentifyInput =
  paths['/api/v1/files/identify']['post']['requestBody']['content']['application/json']
export type FileIdentifyResult =
  paths['/api/v1/files/identify']['post']['responses'][200]['content']['application/json']['data']
export type StrmRepairBatch = components['schemas']['modules_library_STRMRepairBatch']

export async function previewFileBatch(body: FileBatchPreviewInput): Promise<FileBatchRecord> {
  const res = await openapiClient.POST('/api/v1/files/batches/preview', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function getFileBatch(id: string): Promise<FileBatchRecord> {
  const res = await openapiClient.GET('/api/v1/files/batches/{id}', {
    params: { path: { id } },
  })
  return unwrap(res)
}

export async function approveFileBatch(id: string, digest: string): Promise<FileBatchRecord> {
  const res = await openapiClient.POST('/api/v1/files/batches/{id}/approve', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true, digest },
  })
  return unwrap(res)
}

export async function reconcileFileBatch(id: string): Promise<FileBatchRecord> {
  const res = await openapiClient.POST('/api/v1/files/batches/{id}/reconcile', {
    params: { path: { id }, header: CSRF_HEADER },
    body: {},
  })
  return unwrap(res)
}

export async function identifyFile(body: FileIdentifyInput): Promise<FileIdentifyResult> {
  const res = await openapiClient.POST('/api/v1/files/identify', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export interface ManagedStrmOutputRow {
  id: string
  title: string
  strmPath: string
}

export async function listManagedStrmOutputs(params?: {
  page?: number
  pageSize?: number
  q?: string
  mediaType?: string
}): Promise<ManagedStrmOutputRow[]> {
  const res = await openapiClient.GET('/api/v1/library/outputs', {
    params: {
      query: {
        kind: 'strm',
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 25,
        q: params?.q || undefined,
        mediaType: params?.mediaType || undefined,
      },
    },
  })
  const data = unwrap(res)
  const rawList = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { items?: unknown[] }).items)
      ? (data as { items: unknown[] }).items
      : []
  const rows: ManagedStrmOutputRow[] = []
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as { id?: string; title?: string; outputs?: Array<{ path?: string; kind?: string }> }
    const strmOut = (rec.outputs ?? []).find((o) => o.kind === 'strm')
    rows.push({
      id: rec.id ?? strmOut?.path ?? String(rows.length),
      title: rec.title || rec.id || '受管媒体',
      strmPath: strmOut?.path ?? '',
    })
  }
  return rows
}

export async function previewStrmRepair(assetIds?: string[]): Promise<StrmRepairBatch> {
  const res = await openapiClient.POST('/api/v1/strm/repairs/preview', {
    params: { header: CSRF_HEADER },
    body: { assetIds: assetIds ?? [] },
  })
  return unwrap(res)
}

export async function diagnoseCloudStorageFile(
  body: { path?: string; pickCode?: string },
): Promise<Record<string, unknown>> {
  const res = await openapiClient.POST('/api/v1/cloudStorage/diagnose', {
    params: { header: CSRF_HEADER },
    body,
  })
  return unwrap(res) as Record<string, unknown>
}

export async function getLibraryOutputContent(id: string, path: string): Promise<string> {
  const res = await openapiClient.GET('/api/v1/library/outputs/{id}/content', {
    params: { path: { id }, query: { path } },
  })
  const raw = unwrap(res)
  if (typeof raw === 'string') return raw
  if (raw && typeof raw === 'object' && 'content' in raw && typeof (raw as { content?: unknown }).content === 'string') {
    return (raw as { content: string }).content
  }
  return JSON.stringify(raw, null, 2)
}

export interface FileOperationItem {
  id: string
  operation?: string
  state?: string
  source?: string
  destination?: string
  message?: string
  updatedAt?: string
}

export async function listFileOperations(): Promise<FileOperationItem[]> {
  const res = await openapiClient.GET('/api/v1/files/operations')
  const raw = unwrap(res)
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown[] }).items)
      ? (raw as { items: unknown[] }).items
      : []
  return list
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((x, idx) => ({
      id: typeof x.id === 'string' ? x.id : String(idx),
      operation: typeof x.operation === 'string' ? x.operation : undefined,
      state: typeof x.state === 'string' ? x.state : undefined,
      source: typeof x.source === 'string' ? x.source : undefined,
      destination: typeof x.destination === 'string' ? x.destination : undefined,
      message: typeof x.message === 'string' ? x.message : undefined,
      updatedAt: typeof x.updatedAt === 'string' ? x.updatedAt : undefined,
    }))
}

export async function reconcileFileOperation(id: string) {
  const res = await openapiClient.POST('/api/v1/files/operations/{id}/reconcile', {
    params: { path: { id }, header: CSRF_HEADER },
    body: {},
  })
  return unwrap(res)
}

export async function getStrmRepair(id: string): Promise<StrmRepairBatch> {
  const res = await openapiClient.GET('/api/v1/strm/repairs/{id}', {
    params: { path: { id } },
  })
  return unwrap(res)
}

export async function approveStrmRepair(id: string, digest: string): Promise<StrmRepairBatch> {
  const res = await openapiClient.POST('/api/v1/strm/repairs/{id}/approve', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true, digest },
  })
  return unwrap(res)
}

export async function retryStrmRepair(id: string, digest: string): Promise<StrmRepairBatch> {
  const res = await openapiClient.POST('/api/v1/strm/repairs/{id}/retry', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true, digest },
  })
  return unwrap(res)
}

export function buildFileBatchPreviewItems(params: {
  connectionId: string
  operation: 'delete' | 'move' | 'import'
  paths: string[]
  destinationDir?: string
  tmdbId?: number
  mediaType?: 'movie' | 'series'
}): { items: NonNullable<FileBatchPreviewInput['items']>; error: string | null } {
  if (params.paths.length === 0) {
    return { items: [], error: '请先勾选至少 1 个文件或目录' }
  }
  if (params.operation === 'move' && !(params.destinationDir ?? '').trim()) {
    return { items: [], error: '批量移动请先填写目标目录路径' }
  }
  if (params.operation === 'import' && (!params.tmdbId || params.tmdbId <= 0)) {
    return { items: [], error: '选中文件入库请先填写有效的 TMDB ID' }
  }
  const dir = normalizeRelativeBrowsePath(params.destinationDir)
  const items: NonNullable<FileBatchPreviewInput['items']> = params.paths.map((source) => {
    const baseName = source.split('/').filter(Boolean).pop() ?? source
    return {
      category: '',
      connectionId: params.connectionId,
      destination: params.operation === 'move' ? (dir ? `${dir}/${baseName}` : baseName) : '',
      episode: 0,
      expectedFileId: '',
      expectedSize: null,
      includeSidecars: true,
      mediaType: params.operation === 'import' ? params.mediaType ?? 'movie' : '',
      name: baseName,
      operation: params.operation,
      resolution: '',
      season: 0,
      source,
      template: '',
      title: '',
      tmdbId: params.operation === 'import' ? params.tmdbId : undefined,
      year: '',
    }
  })
  return { items, error: null }
}
