import { describe, expect, it } from 'vitest'
import { apiClient, components, createElement, pluginUIVersion, useState } from './ui-runtime'
import { hasTrustedReactUI, loadPluginUI } from './esm'

describe('React @mediatool/plugin-ui facade', () => {
  it('exposes React primitives, frozen shadcn components, and typed apiClient', () => {
    expect(pluginUIVersion).toBe('react-v1')
    expect(typeof createElement).toBe('function')
    expect(typeof useState).toBe('function')
    expect(Object.isFrozen(components)).toBe(true)
    expect(components.Button).toBeDefined()
    expect(Object.isFrozen(apiClient)).toBe(true)
    expect(typeof apiClient.GET).toBe('function')
  })

  it('recognizes pinned hello-go React UI and rejects unknown plugins', async () => {
    expect(hasTrustedReactUI('hello-go')).toBe(true)
    expect(hasTrustedReactUI('unknown-remote-plugin')).toBe(false)
    await expect(loadPluginUI('unknown-remote-plugin')).rejects.toThrow('此插件没有已编译的可信 React 界面')
  })
})
