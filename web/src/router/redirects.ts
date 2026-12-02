import { WORKSPACES } from '@/navigation/pages'

export interface RedirectTarget {
  pathname: string
  search?: Record<string, string>
  hash?: string
}

export const LEGACY_DESTINATIONS: Record<string, { pathname: string; tab?: string; extraSearch?: Record<string, string> }> = {
  '/mediaLibrary': { pathname: '/library' },
  '/media-server': { pathname: '/playback', tab: 'settings' },
  '/media-users': { pathname: '/playback', tab: 'users' },
  '/player-access': { pathname: '/playback', tab: 'players' },
  '/cloudStorage': { pathname: '/organize', tab: 'candidates' },
  '/organize-history': { pathname: '/organize', tab: 'history' },
  '/classification': { pathname: '/settings', tab: 'naming' },
  '/cloud-connections': { pathname: '/connections', tab: 'storage' },
  '/strm': { pathname: '/files', tab: 'strm' },
  '/strm-tools': { pathname: '/files', tab: 'tools' },
  '/maintenance': { pathname: '/ops', tab: 'maintenance' },
  '/jobs': { pathname: '/ops', tab: 'jobs' },
  '/logs': { pathname: '/ops', tab: 'logs' },
  '/data': { pathname: '/ops', tab: 'jobs' },
  '/notifications': { pathname: '/connections', tab: 'notifications' },
  '/integrations': { pathname: '/connections', tab: 'storage' },
  '/external-api': { pathname: '/settings', tab: 'api' },
  '/tmdb-cache': { pathname: '/ops', tab: 'cache' },
  '/search-cache': { pathname: '/search', tab: 'history' },
  '/site-templates': { pathname: '/sites', tab: 'templates' },
  '/trends': { pathname: '/ops', tab: 'trends' },
}

const SITE_INTEGRATION_KINDS = new Set(['pt', 'site', 'sites', 'pt-site'])

function toStringRecord(search: URLSearchParams | Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  if (search instanceof URLSearchParams) {
    for (const [k, v] of search.entries()) {
      out[k] = v
    }
    return out
  }
  for (const [k, v] of Object.entries(search)) {
    if (v !== undefined && v !== null && String(v) !== '') {
      out[k] = String(v)
    }
  }
  return out
}

function sameSearch(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a).sort()
  const kb = Object.keys(b).sort()
  if (ka.length !== kb.length) return false
  return ka.every((k, i) => k === kb[i] && a[k] === b[k])
}

/**
 * Resolves any legacy URL or obsolete query parameter combination to its canonical
 * React route (100% preserving all legacy bookmarks and ia.md mappings).
 * Returns null if the location is already canonical.
 */
export function resolveRedirect(
  pathname: string,
  rawSearch: URLSearchParams | Record<string, unknown> = {},
  hash: string = '',
): RedirectTarget | null {
  const query = toStringRecord(rawSearch)

  if (pathname === '/') {
    return { pathname: '/dashboard' }
  }

  // Dynamic legacy path: /integrations/:kind
  if (pathname.startsWith('/integrations/')) {
    const kind = decodeURIComponent(pathname.slice('/integrations/'.length)).toLowerCase()
    if (SITE_INTEGRATION_KINDS.has(kind)) {
      return { pathname: '/sites', search: { ...query, tab: 'accounts' }, hash: hash || undefined }
    }
    const tab = kind === 'downloader' || kind === 'qbittorrent' ? 'downloader' : kind === 'tmdb' || kind === 'proxy' ? 'aux' : kind === 'notifications' ? 'notifications' : 'storage'
    return { pathname: '/connections', search: { ...query, tab }, hash: hash || undefined }
  }

  // /ops or /maintenance with trends selector -> /ops?tab=trends
  if (
    (pathname === '/ops' || pathname === '/maintenance') &&
    (query.tab === 'trends' || query.section === 'trends' || query.view === 'trends' || hash === '#trends' || hash === '#runtime-trends')
  ) {
    const next: Record<string, string> = { ...query, tab: 'trends' }
    if (next.section === 'trends') delete next.section
    if (next.view === 'trends') delete next.view
    if (pathname === '/ops' && sameSearch(query, next)) return null
    return { pathname: '/ops', search: next, hash: hash || undefined }
  }

  // /ops?tab=attention -> /ops?tab=health (ia.md)
  if (pathname === '/ops' && query.tab === 'attention') {
    return { pathname: '/ops', search: { ...query, tab: 'health' }, hash: hash || undefined }
  }

  // Direct legacy path table
  if (Object.hasOwn(LEGACY_DESTINATIONS, pathname)) {
    const dest = LEGACY_DESTINATIONS[pathname]!
    const nextSearch: Record<string, string> = { ...dest.extraSearch, ...query }
    if (pathname === '/cloudStorage' && query.assetId) {
      nextSearch.tab = 'assets'
    } else if (dest.tab) {
      nextSearch.tab = dest.tab
    }
    return {
      pathname: dest.pathname,
      search: Object.keys(nextSearch).length ? nextSearch : undefined,
      hash: hash || undefined,
    }
  }

  // /library?source=plugins -> /search?tab=discover
  if (pathname === '/library' && query.source === 'plugins') {
    const next: Record<string, string> = { ...query, tab: 'discover', kind: query.kind === 'recommend.source' ? 'recommend.source' : 'discover.source' }
    delete next.source
    return { pathname: '/search', search: next, hash: hash || undefined }
  }

  // /settings with tmdb/proxy/cache -> /connections?tab=aux or /ops?tab=cache
  if (pathname === '/settings') {
    if (query.section === 'tmdb' || query.section === 'proxy' || query.tab === 'tmdb' || query.tab === 'proxy' || query.connectionKind === 'tmdb') {
      const next: Record<string, string> = { ...query, tab: 'aux' }
      delete next.section
      return { pathname: '/connections', search: next, hash: hash || undefined }
    }
    if (query.tab === 'cache' || ((!query.tab || query.tab === 'general') && query.section === 'cache')) {
      const next: Record<string, string> = { ...query, tab: 'cache' }
      delete next.section
      return { pathname: '/ops', search: next, hash: hash || undefined }
    }
    const oldMap: Record<string, string> = {
      access: 'general',
      library: 'naming',
      classification: 'naming',
      automation: 'automation',
      account: 'security',
      security: 'security',
      mobile: 'mobile',
      api: 'api',
      general: 'general',
      naming: 'naming',
      about: 'about',
    }
    const tab = query.tab || ''
    const section = query.section || ''
    const resolvedTab = oldMap[(!tab || tab === 'general') && oldMap[section] ? section : tab] || 'general'
    const next: Record<string, string> = { ...query, tab: resolvedTab }
    if (oldMap[section]) delete next.section
    if (!sameSearch(query, next)) {
      return { pathname: '/settings', search: next, hash: hash || undefined }
    }
    return null
  }

  // /organize legacy tab=library or assetId without tab
  if (pathname === '/organize' && (query.tab === 'library' || (!query.tab && query.assetId))) {
    return {
      pathname: '/organize',
      search: { ...query, tab: query.assetId ? 'assets' : 'candidates' },
      hash: hash || undefined,
    }
  }

  // Default tab normalization for multi-tab workspaces
  const ws = WORKSPACES.find((w) => w.path === pathname)
  if (ws && ws.tabs.length > 0) {
    const valid = ws.tabs.some((t) => t.id === query.tab)
    if (!valid) {
      return {
        pathname: ws.path,
        search: { ...query, tab: ws.tabs[0]!.id },
        hash: hash || undefined,
      }
    }
  }

  return null
}

/**
 * Validates that a redirect query parameter is strictly a safe in-app relative path.
 */
export function sanitizeRedirectPath(raw: string | null | undefined, fallback = '/dashboard'): string {
  if (!raw) return fallback
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/login')) {
    return fallback
  }
  return trimmed
}
