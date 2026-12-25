import { APIError, CSRF_HEADER, openapiClient, unwrap, type components, type paths } from './client'

export type CatalogPage = components['schemas']['modules_catalog_Page']
export type CatalogItem = components['schemas']['modules_catalog_Item']
export type CatalogCategory = components['schemas']['modules_catalog_Category']
export type ManagedMediaDetail = components['schemas']['modules_catalog_ManagedDetail']
export type MetadataEditRecord = components['schemas']['modules_metadataedit_Record']
export type ManagedSubtitlesPage = components['schemas']['modules_subtitles_CatalogPage']

export type MetadataPatchInput =
  paths['/api/v1/media/library/managed/{id}/metadata']['patch']['requestBody']['content']['application/json']

export type AssetIdentityInput =
  paths['/api/v1/media/assets/{id}/identity']['post']['requestBody']['content']['application/json']

export interface HierarchyCrumb {
  id: string
  title: string
  level: 'root' | 'series' | 'season'
}

/**
 * Computes responsive poster wall column class using CSS auto-fill grid:
 * - 1440px (with sidebar): ~8 cols
 * - 1280px (with sidebar): ~7 cols
 * - 768px (tablet): ~4 cols
 * - 375px (mobile): ~3 cols
 * Fills full row width with repeat(auto-fill, minmax(...)) without trailing gaps.
 */
export const POSTER_WALL_GRID_CLASS =
  'grid gap-2.5 md:gap-3 grid-cols-[repeat(auto-fill,minmax(102px,1fr))] md:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(130px,1fr))]'

/** Pure helper returning expected column count for a given container content width (for unit tests). */
export function computePosterWallColumns(viewportWidth: number, sidebarWidth = 232): number {
  const isDesktop = viewportWidth >= 1024
  const isTablet = viewportWidth >= 768
  const horizontalPadding = isTablet ? 48 : 32
  const contentWidth = Math.max(0, viewportWidth - (isDesktop ? sidebarWidth : 0) - horizontalPadding)
  const minCardWidth = isDesktop ? 130 : isTablet ? 150 : 102
  const gap = isTablet ? 12 : 10
  return Math.max(1, Math.floor((contentWidth + gap) / (minCardWidth + gap)))
}

export async function listLibraryItems(params?: {
  source?: string
  categoryId?: string
  mediaType?: string
  parentId?: string
  q?: string
  page?: number
  pageSize?: number
}): Promise<CatalogPage> {
  const res = await openapiClient.GET('/api/v1/media/library', {
    params: {
      query: {
        source: params?.source ?? 'managed',
        categoryId: params?.categoryId || undefined,
        mediaType: params?.mediaType || undefined,
        parentId: params?.parentId || undefined,
        q: params?.q?.trim() || undefined,
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 24,
      },
    },
  })
  return unwrap(res)
}

export async function getManagedMediaDetail(id: string): Promise<ManagedMediaDetail> {
  const res = await openapiClient.GET('/api/v1/media/library/managed/{id}', {
    params: { path: { id } },
  })
  return unwrap(res)
}

export async function getManagedSubtitles(id: string): Promise<ManagedSubtitlesPage> {
  const res = await openapiClient.GET('/api/v1/media/library/managed/{id}/subtitles', {
    params: { path: { id } },
  })
  return unwrap(res)
}

export async function getManagedMetadata(id: string): Promise<MetadataEditRecord> {
  const res = await openapiClient.GET('/api/v1/media/library/managed/{id}/metadata', {
    params: { path: { id } },
  })
  return unwrap(res)
}

export async function patchManagedMetadata(
  id: string,
  body: MetadataPatchInput,
): Promise<MetadataEditRecord> {
  const res = await openapiClient.PATCH('/api/v1/media/library/managed/{id}/metadata', {
    params: { path: { id }, header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function updateAssetIdentity(
  assetId: string,
  body: AssetIdentityInput,
): Promise<{ corrected: boolean }> {
  const res = await openapiClient.POST('/api/v1/media/assets/{id}/identity', {
    params: { path: { id: assetId }, header: CSRF_HEADER },
    body,
  })
  const data = unwrap(res)
  return { corrected: Boolean(data.corrected) }
}

export type AssetIdentityPreview = components['schemas']['modules_library_MigrationPreview']

/** Read-only: lists the output files an identity change would write or archive. */
export async function previewAssetIdentity(assetId: string, body: AssetIdentityInput): Promise<AssetIdentityPreview> {
  const res = await openapiClient.POST('/api/v1/media/assets/{id}/identity-preview', {
    params: { path: { id: assetId }, header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export type SubtitleEntry = components['schemas']['modules_subtitles_Entry']
export type SubtitleDetection = components['schemas']['modules_subtitles_LanguageDetection']
export type SubtitleMetadataInput = components['schemas']['modules_subtitles_Metadata']
export type MediaImagesRecord =
  paths['/api/v1/media/library/managed/{id}/images']['get']['responses'][200]['content']['application/json']['data']
export type MediaImageCandidates =
  paths['/api/v1/media/library/managed/{id}/images/candidates']['get']['responses'][200]['content']['application/json']['data']

async function parseMultipartResponse<T>(res: Response): Promise<T> {
  const text = await res.text()
  let parsed: { data?: T; error?: { code?: string; message?: string } } = {}
  try {
    parsed = text ? (JSON.parse(text) as typeof parsed) : {}
  } catch {
    // non-json
  }
  if (!res.ok) {
    throw new APIError(
      res.status,
      parsed.error?.code || 'request_failed',
      parsed.error?.message || `请求失败（HTTP ${res.status}）`,
    )
  }
  return parsed.data as T
}

export const SUBTITLE_MAX_BYTES = 5 * 1024 * 1024
export const SUBTITLE_ALLOWED_EXTS = ['.srt', '.ass', '.ssa', '.vtt'] as const

export function validateSubtitleFile(file: Pick<File, 'name' | 'size'>): string | null {
  const lower = file.name.toLowerCase()
  if (!SUBTITLE_ALLOWED_EXTS.some((ext) => lower.endsWith(ext))) {
    return '仅支持 .srt、.ass、.ssa、.vtt 格式的字幕文件'
  }
  if (file.size <= 0) return '字幕文件不能为空'
  if (file.size > SUBTITLE_MAX_BYTES) return '字幕文件大小不能超过 5 MiB'
  return null
}

export async function identifySubtitleFile(
  file: File,
  encoding = 'auto',
): Promise<SubtitleDetection> {
  const err = validateSubtitleFile(file)
  if (err) throw new Error(err)
  const form = new FormData()
  form.append('file', file, file.name)
  if (encoding) form.append('encoding', encoding)
  const res = await fetch('/api/v1/media/subtitles/identify', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'media-tool' },
    body: form,
  })
  return parseMultipartResponse<SubtitleDetection>(res)
}

export async function uploadAssetSubtitle(
  assetId: string,
  params: {
    file: File
    uploadId: string
    encoding?: string
    language?: string
  },
): Promise<SubtitleEntry> {
  const err = validateSubtitleFile(params.file)
  if (err) throw new Error(err)
  const form = new FormData()
  form.append('file', params.file, params.file.name)
  form.append('uploadId', params.uploadId)
  if (params.encoding) form.append('encoding', params.encoding)
  if (params.language?.trim()) form.append('language', params.language.trim())
  const res = await fetch(`/api/v1/media/assets/${encodeURIComponent(assetId)}/subtitles`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'media-tool' },
    body: form,
  })
  return parseMultipartResponse<SubtitleEntry>(res)
}

export async function patchAssetSubtitle(
  assetId: string,
  subtitleId: string,
  body: SubtitleMetadataInput,
): Promise<SubtitleEntry> {
  const res = await openapiClient.PUT('/api/v1/media/assets/{id}/subtitles/{subtitleId}', {
    params: { path: { id: assetId, subtitleId }, header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}

export async function deleteAssetSubtitle(
  assetId: string,
  subtitleId: string,
  revision = 1,
): Promise<void> {
  const res = await openapiClient.DELETE('/api/v1/media/assets/{id}/subtitles/{subtitleId}', {
    params: { path: { id: assetId, subtitleId }, header: CSRF_HEADER },
    body: { confirm: true, revision: revision >= 1 ? revision : 1 },
  })
  unwrap(res)
}

export async function getManagedImages(id: string): Promise<MediaImagesRecord> {
  const res = await openapiClient.GET('/api/v1/media/library/managed/{id}/images', {
    params: { path: { id } },
  })
  return unwrap(res)
}

export async function getManagedImageCandidates(id: string): Promise<MediaImageCandidates> {
  const res = await openapiClient.GET('/api/v1/media/library/managed/{id}/images/candidates', {
    params: { path: { id } },
  })
  return unwrap(res)
}

export async function uploadManagedImage(
  id: string,
  params: { file: File; kind: 'Primary' | 'Backdrop' | 'Logo'; targetKey: string; revision: number },
): Promise<MediaImagesRecord> {
  const form = new FormData()
  form.append('file', params.file, params.file.name)
  form.append('kind', params.kind)
  form.append('targetKey', params.targetKey)
  form.append('revision', String(params.revision))
  const res = await fetch(`/api/v1/media/library/managed/${encodeURIComponent(id)}/images`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'media-tool' },
    body: form,
  })
  return parseMultipartResponse<MediaImagesRecord>(res)
}

export async function patchManagedImage(
  id: string,
  body: { kind: 'Primary' | 'Backdrop' | 'Logo'; targetKey: string; revision: number; path?: string; reset?: boolean },
): Promise<MediaImagesRecord> {
  const res = await openapiClient.PATCH('/api/v1/media/library/managed/{id}/images', {
    params: { path: { id }, header: CSRF_HEADER },
    body,
  })
  return unwrap(res)
}
