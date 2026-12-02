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
 * Computes responsive poster wall column class matching S3d cinema light spec:
 * 1440px => 6 cols (xl:grid-cols-6), 1280px => 5 cols (lg:grid-cols-5),
 * tablet => 4 cols (sm:grid-cols-4), mobile 375px => 2-3 cols (grid-cols-2).
 */
export const POSTER_WALL_GRID_CLASS =
  'grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'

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
