import { CSRF_HEADER, openapiClient, unwrap, type components, type paths } from './client'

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
