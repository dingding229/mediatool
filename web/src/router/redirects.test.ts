import { describe, expect, it } from 'vitest'
import { resolveRedirect, sanitizeRedirectPath } from './redirects'

/**
 * Independent expected redirect table transcribed directly from scratchpad/s-phase/s3/ia.md
 * (never derived from LEGACY_DESTINATIONS so regressions cannot mask themselves).
 */
const EXPECTED_LEGACY_ROUTES: ReadonlyArray<{
  from: string
  search?: Record<string, string>
  hash?: string
  toPath: string
  toTab?: string
}> = [
  { from: '/', toPath: '/dashboard' },
  { from: '/mediaLibrary', toPath: '/library' },
  { from: '/media-server', toPath: '/playback', toTab: 'settings' },
  { from: '/media-users', toPath: '/playback', toTab: 'users' },
  { from: '/player-access', toPath: '/playback', toTab: 'players' },
  { from: '/cloudStorage', toPath: '/organize', toTab: 'candidates' },
  { from: '/cloudStorage', search: { assetId: 'ast_1' }, toPath: '/organize', toTab: 'assets' },
  { from: '/organize-history', toPath: '/organize', toTab: 'history' },
  { from: '/classification', toPath: '/settings', toTab: 'naming' },
  { from: '/cloud-connections', toPath: '/connections', toTab: 'storage' },
  { from: '/strm', toPath: '/files', toTab: 'strm' },
  { from: '/strm-tools', toPath: '/files', toTab: 'tools' },
  { from: '/maintenance', toPath: '/ops', toTab: 'maintenance' },
  { from: '/maintenance', search: { section: 'trends' }, toPath: '/ops', toTab: 'trends' },
  { from: '/jobs', toPath: '/ops', toTab: 'jobs' },
  { from: '/logs', toPath: '/ops', toTab: 'logs' },
  { from: '/data', toPath: '/ops', toTab: 'jobs' },
  { from: '/notifications', toPath: '/connections', toTab: 'notifications' },
  { from: '/integrations', toPath: '/connections', toTab: 'storage' },
  { from: '/external-api', toPath: '/settings', toTab: 'api' },
  { from: '/tmdb-cache', toPath: '/ops', toTab: 'cache' },
  { from: '/search-cache', toPath: '/search', toTab: 'history' },
  { from: '/site-templates', toPath: '/sites', toTab: 'templates' },
  { from: '/trends', toPath: '/ops', toTab: 'trends' },
  // Dynamic /integrations/:kind
  { from: '/integrations/pt', toPath: '/sites', toTab: 'accounts' },
  { from: '/integrations/sites', toPath: '/sites', toTab: 'accounts' },
  { from: '/integrations/downloader', toPath: '/connections', toTab: 'downloader' },
  { from: '/integrations/qbittorrent', toPath: '/connections', toTab: 'downloader' },
  { from: '/integrations/notifications', toPath: '/connections', toTab: 'notifications' },
  { from: '/integrations/tmdb', toPath: '/connections', toTab: 'aux' },
  { from: '/integrations/proxy', toPath: '/connections', toTab: 'aux' },
  { from: '/integrations/open115', toPath: '/connections', toTab: 'storage' },
  // Legacy in-page tab names & query normalizations from ia.md
  { from: '/ops', search: { tab: 'attention' }, toPath: '/ops', toTab: 'health' },
  { from: '/ops', search: { view: 'trends' }, toPath: '/ops', toTab: 'trends' },
  { from: '/ops', hash: '#runtime-trends', toPath: '/ops', toTab: 'trends' },
  { from: '/library', search: { source: 'plugins' }, toPath: '/search', toTab: 'discover' },
  { from: '/organize', search: { tab: 'library' }, toPath: '/organize', toTab: 'candidates' },
  { from: '/organize', search: { assetId: 'ast_9' }, toPath: '/organize', toTab: 'assets' },
  { from: '/settings', search: { tab: 'access' }, toPath: '/settings', toTab: 'general' },
  { from: '/settings', search: { tab: 'library' }, toPath: '/settings', toTab: 'naming' },
  { from: '/settings', search: { tab: 'classification' }, toPath: '/settings', toTab: 'naming' },
  { from: '/settings', search: { tab: 'account' }, toPath: '/settings', toTab: 'security' },
  { from: '/settings', search: { section: 'classification' }, toPath: '/settings', toTab: 'naming' },
  { from: '/settings', search: { tab: 'tmdb' }, toPath: '/connections', toTab: 'aux' },
  { from: '/settings', search: { tab: 'proxy' }, toPath: '/connections', toTab: 'aux' },
  { from: '/settings', search: { section: 'proxy' }, toPath: '/connections', toTab: 'aux' },
  { from: '/settings', search: { connectionKind: 'tmdb' }, toPath: '/connections', toTab: 'aux' },
  { from: '/settings', search: { tab: 'cache' }, toPath: '/ops', toTab: 'cache' },
  // Missing/invalid tab on multi-tab workspaces normalizes to first tab
  { from: '/connections', toPath: '/connections', toTab: 'storage' },
  { from: '/connections', search: { tab: 'unknown' }, toPath: '/connections', toTab: 'storage' },
  { from: '/files', toPath: '/files', toTab: 'browser' },
  { from: '/playback', toPath: '/playback', toTab: 'settings' },
  { from: '/sites', toPath: '/sites', toTab: 'accounts' },
  { from: '/plugins', toPath: '/plugins', toTab: 'installed' },
]

describe('legacy URL redirects & ia.md independent mapping table', () => {
  it('maps every legacy route and obsolete in-page tab name to its canonical destination', () => {
    for (const tc of EXPECTED_LEGACY_ROUTES) {
      const label = `${tc.from}${tc.search ? '?' + new URLSearchParams(tc.search).toString() : ''}${tc.hash ?? ''}`
      const target = resolveRedirect(tc.from, tc.search ?? {}, tc.hash ?? '')
      expect(target, label).not.toBeNull()
      expect(target?.pathname, label).toBe(tc.toPath)
      if (tc.toTab) {
        expect(target?.search?.tab, label).toBe(tc.toTab)
      }
    }
  })

  it('returns null when route and tab are already canonical', () => {
    expect(resolveRedirect('/dashboard')).toBeNull()
    expect(resolveRedirect('/connections', { tab: 'storage' })).toBeNull()
    expect(resolveRedirect('/settings', { tab: 'naming' })).toBeNull()
    expect(resolveRedirect('/ops', { tab: 'health' })).toBeNull()
  })

  it('sanitizes redirect targets against open redirects', () => {
    expect(sanitizeRedirectPath('/sites?tab=templates')).toBe('/sites?tab=templates')
    expect(sanitizeRedirectPath('//evil.example/phish')).toBe('/dashboard')
    expect(sanitizeRedirectPath('https://evil.example')).toBe('/dashboard')
    expect(sanitizeRedirectPath('/login')).toBe('/dashboard')
  })
})
