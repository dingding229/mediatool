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
