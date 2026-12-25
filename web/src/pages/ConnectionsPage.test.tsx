import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppQueryClient } from '@/api/query-client'
import { ConnectionsPage } from './ConnectionsPage'

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) =>
    select({ location: { pathname: '/connections', search: { tab: 'downloader' } } }),
}))

function renderWith(state: string, readiness: Record<string, unknown>, enabled = true) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input)
    const data = url.endsWith('/api/v1/integrations')
      ? [
          {
            id: 'qb',
            kind: 'qbittorrent',
            name: 'qB 下载器',
            enabled,
            settings: {},
            secretFields: [],
            revision: 1,
            lastCheckState: state,
            lastCheckMessage: String(readiness.message ?? ''),
            updatedAt: '2026-12-25T00:00:00Z',
            readiness: { nextAction: 'test_connection', ...readiness },
          },
        ]
      : null
    return new Response(JSON.stringify({ data }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <ConnectionsPage />
    </QueryClientProvider>,
  )
  return screen.findByText('qB 下载器')
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// States below are exactly what ConnectionReadiness / Repository.scan emit.
describe('ConnectionsPage 连接状态徽标', () => {
  it('检测失败显示连接异常与原因', async () => {
    await renderWith('unavailable', { state: 'unavailable', reason: 'last_probe_failed', message: '无法连接下载器' })
    expect(screen.getByText('连接异常')).toBeInTheDocument()
    expect(screen.getByText(/无法连接下载器/)).toBeInTheDocument()
  })

  it('检测成功显示已连通', async () => {
    await renderWith('ready', { state: 'ready', reason: 'fresh_saved_probe', message: '连接成功' })
    expect(screen.getByText('已连通')).toBeInTheDocument()
  })

  it('尚无有效检测时不误报异常', async () => {
    await renderWith('unavailable', { state: 'unavailable', reason: 'probe_missing_or_stale' })
    expect(screen.getByText('待检测')).toBeInTheDocument()
    expect(screen.queryByText('连接异常')).not.toBeInTheDocument()
  })

  it('停用连接只显示已停用', async () => {
    await renderWith('disabled', { state: 'disabled', reason: 'administrator_enable_required' }, false)
    expect(screen.getByText('已停用')).toBeInTheDocument()
  })
})
