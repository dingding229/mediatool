import { useCallback } from 'react'
import { useNavigate, useRouterState } from '@tanstack/react-router'

/**
 * Constructs a clean search object when switching primary page tabs (S1-10):
 * drops all query params owned by the previous tab (page, pageSize, q, state,
 * module, instance, userId, section, etc.) so stale filters never leak across tabs.
 */
export function buildTabSwitchSearch(nextTab: string, preserveKeys: readonly string[] = [], currentSearch: Record<string, unknown> = {}): Record<string, string> {
  const next: Record<string, string> = { tab: nextTab }
  for (const key of preserveKeys) {
    const val = currentSearch[key]
    if (val !== undefined && val !== null && String(val) !== '') {
      next[key] = String(val)
    }
  }
  return next
}

export function useTabSearch(defaultTab: string, validTabs: readonly string[]) {
  const navigate = useNavigate()
  const location = useRouterState({ select: (s) => s.location })
  const searchObj = (location.search ?? {}) as Record<string, unknown>
  const rawTab = typeof searchObj.tab === 'string' ? searchObj.tab : ''
  const activeTab = validTabs.includes(rawTab) ? rawTab : defaultTab

  const setTab = useCallback(
    (nextTab: string, preserveKeys: readonly string[] = []) => {
      const nextSearch = buildTabSwitchSearch(nextTab, preserveKeys, searchObj)
      void navigate({
        to: location.pathname as never,
        search: nextSearch as never,
        replace: false,
      })
    },
    [location.pathname, navigate, searchObj],
  )

  return { activeTab, setTab, search: searchObj }
}
