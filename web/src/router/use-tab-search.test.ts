import { describe, expect, it } from 'vitest'
import { isChunkLoadError, reserveChunkReload } from './chunk-recovery'
import { buildTabSwitchSearch } from './use-tab-search'

describe('tab search cleanup (S1-10) & chunk recovery', () => {
  it('clears previous tab exclusive query parameters on tab switch', () => {
    const prev = { tab: 'logs', page: '3', q: 'error', module: 'plugins', instance: 'inst_1' }
    expect(buildTabSwitchSearch('jobs', [], prev)).toEqual({ tab: 'jobs' })
    expect(buildTabSwitchSearch('jobs', ['module'], prev)).toEqual({ tab: 'jobs', module: 'plugins' })
  })

  it('detects dynamic import chunk load errors and enforces 30s reload cooldown', () => {
    expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /assets/x.js'))).toBe(true)
    expect(isChunkLoadError(new Error('ordinary runtime error'))).toBe(false)

    const map = new Map<string, string>()
    const store = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    }
    expect(reserveChunkReload(store, 'http://localhost/dashboard', 1000)).toBe(true)
    expect(reserveChunkReload(store, 'http://localhost/dashboard', 5000)).toBe(false)
    expect(reserveChunkReload(store, 'http://localhost/dashboard', 35_000)).toBe(true)
  })
})
