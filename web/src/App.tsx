import { useEffect, useMemo } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { createAppQueryClient } from '@/api/query-client'
import { Toaster, toast } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { installChunkRecovery } from '@/router/chunk-recovery'
import { createAppRouter } from '@/router/router'
import { useUIPrefs } from '@/stores/ui-prefs'

export function App() {
  const theme = useUIPrefs((s) => s.theme)
  const queryClient = useMemo(() => createAppQueryClient(), [])
  const router = useMemo(() => createAppRouter(queryClient), [queryClient])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#090b10' : '#faf8f5')
    }
  }, [theme])

  useEffect(() => {
    return installChunkRecovery(() => {
      toast.error('页面资源已更新，请手动刷新浏览器以加载最新版本')
    })
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={250}>
        <RouterProvider router={router} />
        <Toaster theme={theme} />
      </TooltipProvider>
    </QueryClientProvider>
  )
}
export default App
