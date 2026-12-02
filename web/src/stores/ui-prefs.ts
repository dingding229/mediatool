import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type ThemeMode = 'light' | 'dark'

interface UIPrefsState {
  theme: ThemeMode
  sidebarCollapsed: boolean
  heroCollapsed: boolean
  setTheme: (theme: ThemeMode) => void
  toggleTheme: () => void
  setSidebarCollapsed: (collapsed: boolean) => void
  toggleSidebar: () => void
  setHeroCollapsed: (collapsed: boolean) => void
}

/**
 * Stores UI preferences ONLY (theme, sidebar collapsed, dashboard screen banner collapsed).
 * Operational / mutation locks are strictly forbidden in localStorage/sessionStorage.
 */
export const useUIPrefs = create<UIPrefsState>()(
  persist(
    (set) => ({
      theme: 'light',
      sidebarCollapsed: false,
      heroCollapsed: false,
      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setHeroCollapsed: (heroCollapsed) => set({ heroCollapsed }),
    }),
    {
      name: 'media-tool:ui-prefs:v1',
    },
  ),
)
