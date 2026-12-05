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

export type PluginRunInput =
  paths['/api/v1/plugins/{id}/run']['post']['requestBody']['content']['application/json']

export type PluginRunRecord = NonNullable<
  paths['/api/v1/plugins/{id}/runs']['get']['responses']['200']['content']['application/json']['data']
>[number]

export interface PluginWorkflowItem {
  id: string
  name: string
  enabled: boolean
  state?: string
  description?: string
}

export interface RunnablePluginExtension {
  kind: 'command' | 'service' | 'action'
  id: string
}

export type PluginWorkflowOperationInput =
  paths['/api/v1/plugins/workflows']['post']['requestBody']['content']['application/json']

export interface PluginFormSelectItem {
  title?: string
  label?: string
  value: string | number
}

export interface PluginFormNode {
  component?: string
  model?: string
  props?: {
    label?: string
    title?: string
    hint?: string
    placeholder?: string
    type?: string
    required?: boolean
    min?: number
    max?: number
    items?: Array<string | PluginFormSelectItem>
  }
  children?: PluginFormNode[]
}

export interface StaticPluginForm {
  content: PluginFormNode[]
  defaults: Record<string, unknown>
}

export function staticPluginForm(pluginId: string): StaticPluginForm | null {
  const forms = inventory.forms as Record<string, StaticPluginForm | undefined> | undefined
  const form = forms?.[pluginId]
  if (!form || !Array.isArray(form.content)) return null
  return {
    content: form.content,
    defaults: form.defaults && typeof form.defaults === 'object' ? form.defaults : {},
  }
}

export function buildPluginConfigModel(
  pluginId: string,
  savedValue: unknown,
): Record<string, unknown> {
  const form = staticPluginForm(pluginId)
  const base: Record<string, unknown> = { ...(form?.defaults ?? {}) }
  if (savedValue && typeof savedValue === 'object' && !Array.isArray(savedValue)) {
    for (const [k, v] of Object.entries(savedValue)) {
      base[k] = v
    }
  }
  return base
}

export function validatePluginConfigForm(
  pluginId: string,
  model: Record<string, unknown>,
): string {
  const form = staticPluginForm(pluginId)
  if (!form) return ''
  const walk = (nodes: PluginFormNode[]): string => {
    for (const node of nodes) {
      if (node.model) {
        const val = model[node.model]
        const label = node.props?.label || node.props?.title || node.model
        if (node.props?.required && (val === undefined || val === null || String(val).trim() === '')) {
          return `请填写「${label}」`
        }
        if (node.component === 'VNumberInput' && val !== undefined && val !== null && String(val).trim() !== '') {
          const n = Number(val)
          if (!Number.isFinite(n)) return `「${label}」须为有效数字`
          if (typeof node.props?.min === 'number' && n < node.props.min) {
            return `「${label}」不能小于 ${node.props.min}`
          }
          if (typeof node.props?.max === 'number' && n > node.props.max) {
            return `「${label}」不能大于 ${node.props.max}`
          }
        }
        if (node.component === 'VCronInput' && typeof val === 'string' && val.trim() !== '') {
          const parts = val.trim().split(/\s+/).filter(Boolean)
          if (parts.length !== 5) {
            return `「${label}」须为 5 段 Cron 表达式`
          }
        }
      }
      if (node.children?.length) {
        const childErr = walk(node.children)
        if (childErr) return childErr
      }
    }
    return ''
  }
  return walk(form.content)
}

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

export async function runPluginExtension(id: string, input: PluginRunInput) {
  const operationKey =
    input.operationKey && input.operationKey.length >= 8
      ? input.operationKey
      : `run-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const res = await openapiClient.POST('/api/v1/plugins/{id}/run', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { ...input, operationKey },
  })
  return unwrap(res)
}

export function staticPluginRunnableExtensions(pluginId: string): RunnablePluginExtension[] {
  const manifest = inventory.manifests.find((m) => m.id === pluginId)
  if (!manifest?.extensions) return []
  const out: RunnablePluginExtension[] = []
  const ext = manifest.extensions as {
    commands?: string[]
    services?: string[]
    actions?: string[]
  }
  for (const id of ext.commands ?? []) {
    out.push({ kind: 'command', id })
  }
  for (const id of ext.services ?? []) {
    out.push({ kind: 'service', id })
  }
  for (const id of ext.actions ?? []) {
    out.push({ kind: 'action', id })
  }
  return out
}

export async function listPluginRuns(id: string): Promise<PluginRunRecord[]> {
  const res = await openapiClient.GET('/api/v1/plugins/{id}/runs', {
    params: { path: { id } },
  })
  return unwrap(res) ?? []
}

export async function listPluginWorkflows(): Promise<PluginWorkflowItem[]> {
  const res = await openapiClient.GET('/api/v1/plugins/workflows')
  const raw = unwrap(res)
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { workflows?: unknown[] }).workflows)
      ? (raw as { workflows: unknown[] }).workflows
      : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown[] }).items)
        ? (raw as { items: unknown[] }).items
        : []
  const out: PluginWorkflowItem[] = []
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as Record<string, unknown>
    const id = typeof rec.id === 'string' ? rec.id : ''
    if (!id) continue
    out.push({
      id,
      name: typeof rec.name === 'string' && rec.name ? rec.name : id,
      enabled: rec.enabled !== false,
      state: typeof rec.state === 'string' ? rec.state : undefined,
      description: typeof rec.description === 'string' ? rec.description : undefined,
    })
  }
  return out
}

export async function operatePluginWorkflow(input: PluginWorkflowOperationInput) {
  const operationKey =
    input.operationKey && input.operationKey.length >= 8
      ? input.operationKey
      : `wf-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const res = await openapiClient.POST('/api/v1/plugins/workflows', {
    params: { header: CSRF_HEADER },
    body: { ...input, operationKey },
  })
  return unwrap(res)
}

export interface PluginWorkflowDefinitionDetail {
  dag?: { id?: string; [key: string]: unknown }
  fingerprint?: string
  revision?: number
}

export async function getPluginWorkflowDefinition(id: string): Promise<PluginWorkflowDefinitionDetail> {
  const res = await openapiClient.GET('/api/v1/plugins/workflows', {
    params: { query: { view: 'definition', workflowId: id } },
  })
  const raw = unwrap(res)
  if (!raw || typeof raw !== 'object') return {}
  return raw as PluginWorkflowDefinitionDetail
}

export async function listPluginWorkflowRuns(
  id: string,
  page = 1,
  pageSize: 10 | 20 | 25 | 50 | 100 = 25,
) {
  const res = await openapiClient.GET('/api/v1/plugins/workflows', {
    params: { query: { view: 'runs', workflowId: id, page, pageSize } },
  })
  return unwrap(res)
}

export interface CreatedPluginApiKey {
  id?: string
  key?: string
  token?: string
  name?: string
}

export async function createPluginApiKey(
  id: string,
  body: { name?: string; routes?: string[] | null; expiresAt?: string },
): Promise<CreatedPluginApiKey> {
  const res = await openapiClient.POST('/api/v1/plugins/{id}/api-keys', {
    params: { path: { id }, header: CSRF_HEADER },
    body: { confirm: true, ...body },
  })
  const raw = unwrap(res)
  return raw && typeof raw === 'object' ? (raw as CreatedPluginApiKey) : {}
}

export async function revokePluginApiKey(id: string, key: string) {
  const res = await openapiClient.POST('/api/v1/plugins/{id}/api-keys/{key}/revoke', {
    params: { path: { id, key }, header: CSRF_HEADER },
    body: { confirm: true },
  })
  return unwrap(res)
}
