import { post, request } from './client'
import inventory from '../../../internal/modules/plugins/v2/library.json'

export const pluginPin = inventory.pin

export interface Permission {
  scope: string
  resources?: Record<string, string[]>
}

export interface PluginMetadata {
  id: string
  name: string
  version: string
  description: string
  author?: string
  icon?: string
  level?: number
  history?: Record<string, string>
  permissions: Permission[]
  extensions?: {
    titles?: Record<string, string>
    services?: string[]
    commands?: string[]
    actions?: string[]
  }
}

export interface PluginDefinition {
  manifest: PluginMetadata
  fingerprint: string
  installedCount?: number
}

export interface PluginInstance {
  id: string
  pluginId: string
  displayName?: string
  desiredState: 'enabled' | 'disabled' | 'absent'
  state: string
  revision: number
  reason: string
  metadata?: PluginMetadata
  availability?: string
}

export interface PluginOperation {
  operationKey: string
  kind: 'install' | 'enable' | 'disable' | 'clone' | 'configure' | 'review' | 'remove'
  instanceId?: string
  pluginId?: string
  displayName?: string
  fingerprint: string
  expectedRevision: number
  confirm: boolean
  scopes: string[]
  config?: unknown
}

export interface Inspection {
  instance: PluginInstance
  config: { value: unknown; revision: number }
  fingerprint: string
}

export const dangerousScope = (scope: string) =>
  inventory.hostMethods.some((m) => m.scope === scope && m.level === 'D') ||
  /^(auth\.provider$|agent\.tools$|system\.exec|downloads\.add$|sites\.request$|sites\.templates\.select$|sites\.content\.raw$|network|fs\.media|ui\.trusted|api\.public|settings\.write|events\.chain\.|module\.)/.test(
    scope,
  ) ||
  /\.(write|delete|execute)$/.test(scope)

export const catalog = (page = 1, pageSize = 200, q = '') =>
  request<{ items: PluginDefinition[]; total: number }>(
    `/plugins/catalog?page=${page}&pageSize=${pageSize}${q ? `&q=${encodeURIComponent(q)}` : ''}`,
  )

export interface ReviewPlan {
  instance: PluginInstance
  current: PluginMetadata
  availability: string
  fingerprint: string
  approvedVersion: string
  baselineKnown: boolean
  approvedScopes: string[]
  added: string[]
  removed: string[]
  changed: string[]
  needsReview: boolean
}

export const reviewPlan = (id: string) => request<ReviewPlan>(`/plugins/${encodeURIComponent(id)}/review`)
export const instances = (page = 1, pageSize = 50) => request<PluginInstance[]>(`/plugins?page=${page}&pageSize=${pageSize}`)
export const inspect = (id: string) => request<Inspection>(`/plugins/${encodeURIComponent(id)}`)
export const operate = (input: PluginOperation) => post<PluginInstance>('/plugins/operations', input)
export const uiSurfaces = () => request<Array<{ instanceId: string; pluginId: string }>>('/plugins/ui-surfaces')
