import { CSRF_HEADER, openapiClient, unwrap, type components, type ListPage, type paths } from './client'

export type FileRoot = components['schemas']['modules_filemanager_Root']
export type FileOperationPlan = components['schemas']['modules_filemanager_Plan']
export type FileOperationResult = components['schemas']['modules_filemanager_Result']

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

function mapFileEntry(raw: Record<string, unknown>): FileEntry {
  return {
    id: String(raw.id ?? raw.fileId ?? raw.path ?? raw.name ?? ''),
    name: String(raw.name ?? ''),
    path: String(raw.path ?? ''),
    isDir: Boolean(raw.isDir ?? raw.dir ?? raw.type === 'dir' ?? raw.kind === 'dir'),
    size: typeof raw.size === 'number' ? raw.size : 0,
    modifiedAt: typeof raw.modifiedAt === 'string' ? raw.modifiedAt : undefined,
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
  const res = await openapiClient.GET('/api/v1/files', {
    params: {
      query: {
        connectionId: params.connectionId || undefined,
        path: params.path || '/',
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 50,
      },
    },
  })
  const data = unwrap(res)
  const record = (data && !Array.isArray(data) ? data : {}) as Record<string, unknown>
  const rawItems = Array.isArray(data)
    ? data
    : Array.isArray(record.items)
      ? record.items
      : Array.isArray(record.entries)
        ? record.entries
        : []
  const items = rawItems
    .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
    .map(mapFileEntry)
  const total = typeof record.total === 'number' ? record.total : items.length
  const currentPath = typeof record.path === 'string' ? record.path : params.path || '/'
  return {
    items,
    total,
    page: typeof record.page === 'number' ? record.page : params.page ?? 1,
    pageSize: typeof record.pageSize === 'number' ? record.pageSize : params.pageSize ?? 50,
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
