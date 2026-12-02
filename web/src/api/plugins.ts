import { CSRF_HEADER, openapiClient, unwrap, type components, type paths } from './client'
import inventory from '../../../internal/modules/plugins/v2/library.json'

export const pluginPin = inventory.pin

export type PluginMetadata = components['schemas']['modules_plugins_v2_Metadata']
export type Permission = NonNullable<PluginMetadata['permissions']>[number]
export type PluginDefinition = components['schemas']['modules_plugins_v2_Definition']
export type PluginInstance = components['schemas']['modules_plugins_v2_Instance']
export type Inspection = components['schemas']['platform_httpapi_pluginConfiguration']
export type ReviewPlan = components['schemas']['modules_plugins_v2_ReviewPlan']
export type PluginUISurface = components['schemas']['modules_plugins_v2_UISurface']

export type PluginOperation =
  paths['/api/v1/plugins/operations']['post']['requestBody']['content']['application/json']

export const dangerousScope = (scope: string) =>
  inventory.hostMethods.some((m) => m.scope === scope && m.level === 'D') ||
  /^(auth\.provider$|agent\.tools$|system\.exec|downloads\.add$|sites\.request$|sites\.templates\.select$|sites\.content\.raw$|network|fs\.media|ui\.trusted|api\.public|settings\.write|events\.chain\.|module\.)/.test(
    scope,
  ) ||
  /\.(write|delete|execute)$/.test(scope)

export async function catalog(
  page = 1,
  pageSize = 200,
  q = '',
): Promise<{ items: PluginDefinition[]; total: number }> {
  const res = await openapiClient.GET('/api/v1/plugins/catalog', {
    params: {
      query: {
        page,
        pageSize,
        q: q || undefined,
      },
    },
  })
  const data = unwrap(res)
  return {
    items: data.items ?? [],
    total: data.total,
  }
}

export async function reviewPlan(id: string): Promise<ReviewPlan> {
  const res = await openapiClient.GET('/api/v1/plugins/{id}/review', {
    params: { path: { id } },
  })
  return unwrap(res)
}

export async function instances(
  page = 1,
  pageSize = 50,
  q = '',
): Promise<{ items: PluginInstance[]; total: number }> {
  const res = await openapiClient.GET('/api/v1/plugins', {
    params: {
      query: { page, pageSize, q: q || undefined },
    },
  })
  const data = unwrap(res)
  if (Array.isArray(data)) return { items: data, total: data.length }
  return {
    items: data?.items ?? [],
    total: data?.total ?? 0,
  }
}

/**
 * Formats plugin instance display name without exposing internal code unless needed,
 * distinguishing multi-instance / cloned plugins cleanly (S1-21).
 */
export function formatPluginInstanceLabel(
  inst: Pick<PluginInstance, 'id' | 'displayName' | 'pluginId' | 'metadata'>,
): string {
  const custom = (inst.displayName || '').trim()
  if (custom) return custom
  const base = (inst.metadata?.name || inst.pluginId || '').trim()
  const shortId = inst.id ? inst.id.slice(0, 6) : ''
  return shortId ? `${base} · #${shortId}` : base
}

export async function inspect(id: string): Promise<Inspection> {
  const res = await openapiClient.GET('/api/v1/plugins/{id}', {
    params: { path: { id } },
  })
  return unwrap(res)
}

export async function operate(input: PluginOperation): Promise<PluginInstance> {
  const operationKey =
    input.operationKey && input.operationKey.length >= 8
      ? input.operationKey
      : `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const res = await openapiClient.POST('/api/v1/plugins/operations', {
    params: { header: CSRF_HEADER },
    body: {
      ...input,
      operationKey,
    },
  })
  return unwrap(res)
}

export async function uiSurfaces(): Promise<PluginUISurface[]> {
  const res = await openapiClient.GET('/api/v1/plugins/ui-surfaces')
  return unwrap(res) ?? []
}
