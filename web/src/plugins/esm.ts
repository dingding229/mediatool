import type React from 'react'
import inventory from '../../../internal/modules/plugins/v2/library.json'

export interface PluginSurfaceProps {
  instanceId: string
  pluginId: string
  pageKey?: string
}

export type PluginSurfaceComponent = React.ComponentType<PluginSurfaceProps>

const modules = import.meta.glob<{ default: PluginSurfaceComponent }>(
  '../../plugin-ui/*/ui/dist/*.{js,mjs}',
)

interface InventoryManifest {
  id: string
  name?: string
  ui?: { mode?: string; entry?: string; sidebar?: Array<{ page: string; title?: string }> }
  permissions?: Array<{ scope?: string }>
}

interface InventoryResource {
  id: string
  path: string
}

interface PluginInventory {
  manifests: InventoryManifest[]
  resources: InventoryResource[]
}

const typedInventory = inventory as unknown as PluginInventory

export function getPluginSidebarManifests(): InventoryManifest[] {
  return typedInventory.manifests
}

/**
 * Loads a build-time bundled React plugin ESM surface strictly from the immutable
 * compiled inventory (`library.json`). Never fetches or evaluates remote UI code.
 */
export async function loadPluginUI(id: string): Promise<PluginSurfaceComponent> {
  const manifest = typedInventory.manifests.find((m) => m.id === id)
  if (
    !manifest ||
    manifest.ui?.mode !== 'react' ||
    !(manifest.permissions ?? []).some((p) => p.scope === 'ui.trusted')
  ) {
    throw new Error('此插件没有已编译的可信 React 界面')
  }
  const entry = manifest.ui.entry
  if (!entry || !typedInventory.resources.some((r) => r.id === id && r.path === entry)) {
    throw new Error('插件界面与构建清单不一致')
  }
  const loader = modules[`../../plugin-ui/${id}/${entry}`]
  if (!loader) {
    throw new Error('当前镜像未包含此插件界面')
  }
  const mod = await loader()
  if (typeof mod.default !== 'function') {
    throw new Error('插件界面模块未导出有效的 React 组件')
  }
  return mod.default
}

export function hasTrustedReactUI(id: string): boolean {
  const manifest = typedInventory.manifests.find((m) => m.id === id)
  if (!manifest || manifest.ui?.mode !== 'react') return false
  if (!(manifest.permissions ?? []).some((p) => p.scope === 'ui.trusted')) return false
  const entry = manifest.ui.entry
  return Boolean(entry && typedInventory.resources.some((r) => r.id === id && r.path === entry))
}
