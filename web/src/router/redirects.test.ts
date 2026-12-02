import { describe, expect, it } from 'vitest'
import { LEGACY_DESTINATIONS, resolveRedirect, sanitizeRedirectPath } from './redirects'

describe('legacy URL redirects & ia.md mappings', () => {
  it('redirects every legacy destination path accurately', () => {
    for (const [legacyPath, expected] of Object.entries(LEGACY_DESTINATIONS)) {
      const target = resolveRedirect(legacyPath)
      expect(target, legacyPath).not.toBeNull()
      expect(target?.pathname, legacyPath).toBe(expected.pathname)
      if (expected.tab) {
        expect(target?.search?.tab, legacyPath).toBe(expected.tab)
      }
    }
  })

  it('handles special query normalizations from ia.md', () => {
    expect(resolveRedirect('/ops', { tab: 'attention' })).toEqual({ pathname: '/ops', search: { tab: 'health' }, hash: undefined })
    expect(resolveRedirect('/trends')).toEqual({ pathname: '/ops', search: { tab: 'trends' }, hash: undefined })
    expect(resolveRedirect('/maintenance', { section: 'trends' })).toEqual({ pathname: '/ops', search: { tab: 'trends' }, hash: undefined })
    expect(resolveRedirect('/library', { source: 'plugins' })).toEqual({
      pathname: '/search',
      search: { tab: 'discover', kind: 'discover.source' },
      hash: undefined,
    })
    expect(resolveRedirect('/settings', { tab: 'tmdb' })).toEqual({
      pathname: '/connections',
      search: { tab: 'aux' },
      hash: undefined,
    })
    expect(resolveRedirect('/settings', { tab: 'cache' })).toEqual({
      pathname: '/ops',
      search: { tab: 'cache' },
      hash: undefined,
    })
    expect(resolveRedirect('/cloudStorage', { assetId: 'a1' })).toEqual({
      pathname: '/organize',
      search: { assetId: 'a1', tab: 'assets' },
      hash: undefined,
    })
    expect(resolveRedirect('/integrations/pt')).toEqual({
      pathname: '/sites',
      search: { tab: 'accounts' },
      hash: undefined,
    })
    expect(resolveRedirect('/integrations/downloader')).toEqual({
      pathname: '/connections',
      search: { tab: 'downloader' },
      hash: undefined,
    })
  })

  it('sanitizes redirect targets against open redirects', () => {
    expect(sanitizeRedirectPath('/sites?tab=templates')).toBe('/sites?tab=templates')
    expect(sanitizeRedirectPath('//evil.example/phish')).toBe('/dashboard')
    expect(sanitizeRedirectPath('https://evil.example')).toBe('/dashboard')
    expect(sanitizeRedirectPath('/login')).toBe('/dashboard')
  })
})
