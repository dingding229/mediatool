import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAppQueryClient } from '@/api/query-client'
import { OrganizePage } from './OrganizePage'

const mockNavigate = vi.fn()
let mockSearch: Record<string, unknown> = {}

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) =>
    select({ location: { pathname: '/organize', search: mockSearch } }),
}))

interface Call {
  method: string
  path: string
  query: URLSearchParams
  body: Record<string, unknown> | undefined
}
type Handler = (call: Call) => { status?: number; data?: unknown; error?: { code: string; message: string } }

let calls: Call[] = []
let handlers: Record<string, Handler> = {}

const emptyPage = { items: [], total: 0, page: 1, pageSize: 25 }

function renderPage(search: Record<string, unknown>) {
  mockSearch = search
  return render(
    <QueryClientProvider client={createAppQueryClient()}>
      <OrganizePage />
    </QueryClientProvider>,
  )
}

const sent = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path)

beforeEach(() => {
  calls = []
  handlers = {}
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const req = input instanceof Request ? input : new Request(new URL(String(input), 'http://localhost'), init)
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.text()
    const call: Call = {
      method: req.method,
      path: url.pathname,
      query: url.searchParams,
      body: text ? (JSON.parse(text) as Record<string, unknown>) : undefined,
    }
    calls.push(call)
    const res = handlers[`${call.method} ${call.path}`]?.(call) ?? { data: emptyPage }
    return new Response(JSON.stringify(res.error ? { error: res.error } : { data: res.data }), {
      status: res.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    })
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  mockNavigate.mockReset()
})

const seriesAsset = {
  id: 'asset-s0',
  title: '绝命毒师',
  mediaType: 'series',
  tmdbId: 1396,
  season: 0,
  episodes: [3, 4],
  path: '/115/TV/Breaking.Bad.S00E03E04.mkv',
  state: 'present',
  artifactsState: 'ready',
  createdAt: '2026-12-02T04:00:00Z',
  fileScoped: true,
  poster: '',
  revision: 7,
  revoked: false,
}

function serveAsset(asset: Record<string, unknown>) {
  handlers['GET /api/v1/media/assets'] = () => ({ data: { ...emptyPage, items: [asset], total: 1 } })
}

describe('OrganizePage 已入库剧集身份修正', () => {
  const identityPath = '/api/v1/media/assets/asset-s0/identity'

  it('默认带出当前 TMDB、季（含第 0 季）与集号，仅改 TMDB 时直接提交完整季集', async () => {
    serveAsset(seriesAsset)
    handlers[`POST ${identityPath}`] = () => ({ data: { corrected: true } })
    renderPage({ tab: 'assets' })
    fireEvent.click(await screen.findByRole('button', { name: '修正身份' }))

    expect(screen.getByLabelText('TMDB ID')).toHaveValue('1396')
    expect(screen.getByLabelText(/季数/)).toHaveValue(0)
    expect(screen.getByLabelText(/集数/)).toHaveValue('3,4')

    fireEvent.change(screen.getByLabelText('TMDB ID'), { target: { value: '60059' } })
    fireEvent.click(screen.getByRole('button', { name: '保存身份' }))
    await waitFor(() => expect(sent('POST', identityPath)).toHaveLength(1))
    expect(sent('POST', identityPath)[0]!.body).toMatchObject({
      tmdbId: 60059,
      mediaType: 'series',
      season: 0,
      episodes: [3, 4],
      revision: 7,
      migrateOutputs: false,
    })
  })

  it('改季号时先预览输出迁移，用户确认后才带 planDigest 提交', async () => {
    serveAsset({ ...seriesAsset, season: 1 })
    handlers[`POST ${identityPath}-preview`] = () => ({
      data: {
        assetId: 'asset-s0',
        revision: 7,
        planDigest: 'digest-1',
        cloudFileUnchanged: true,
        playbackGrantUnchanged: true,
        outputProjectionMode: 'single_file',
        sharedNfoRetained: true,
        wholeFilePlayback: true,
        operations: [{ path: 'TV/Specials/S00E03.strm', kind: 'strm', operation: 'write' }],
      },
    })
    handlers[`POST ${identityPath}`] = () => ({ data: { corrected: true } })
    renderPage({ tab: 'assets' })
    fireEvent.click(await screen.findByRole('button', { name: '修正身份' }))
    fireEvent.change(screen.getByLabelText(/季数/), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: '预览影响' }))

    expect(await screen.findByText('TV/Specials/S00E03.strm')).toBeInTheDocument()
    expect(sent('POST', identityPath)).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: '确认迁移并保存' }))
    await waitFor(() => expect(sent('POST', identityPath)).toHaveLength(1))
    expect(sent('POST', identityPath)[0]!.body).toMatchObject({
      season: 0,
      episodes: [3, 4],
      migrateOutputs: true,
      planDigest: 'digest-1',
    })
  })

  it('电影改为剧集时季集留空，未填写不提交也不猜测', async () => {
    serveAsset({ ...seriesAsset, season: null, episodes: [] })
    renderPage({ tab: 'assets' })
    fireEvent.click(await screen.findByRole('button', { name: '修正身份' }))
    expect(screen.getByLabelText(/季数/)).toHaveValue(null)
    expect(screen.getByLabelText(/集数/)).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: /保存身份|预览影响/ }))
    expect(await screen.findByText(/请填写季数/)).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  })
})

describe('OrganizePage 候选确认季集', () => {
  const candidate = {
    id: 'cand-1',
    name: 'Show.mkv',
    path: '/115/Show.mkv',
    size: 1,
    state: 'pending',
    revision: 2,
  }

  it('未识别的候选切换为剧集时季集留空', async () => {
    handlers['GET /api/v1/library/candidates'] = () => ({ data: { ...emptyPage, items: [candidate], total: 1 } })
    handlers['POST /api/v1/library/candidates/cand-1/recognize'] = () => ({
      data: {
        candidate,
        evidence: [],
        fileDigest: 'fd',
        needsConfirmation: true,
        matches: [],
        selected: { id: 1396, mediaType: 'series', title: '绝命毒师', overview: '', posterPath: '', year: '2008' },
        hint: { mediaType: 'unknown', season: 0, episode: 0, episodes: [] },
      },
    })
    renderPage({ tab: 'candidates' })
    fireEvent.click(await screen.findByRole('button', { name: '重新识别' }))
    await screen.findByText(/TMDB 1396/)
    fireEvent.click(screen.getByRole('button', { name: '修正并确认' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText(/季数/)).toHaveValue(null)
    expect(within(dialog).getByLabelText(/集数/)).toHaveValue('')
  })
})

describe('OrganizePage 待确认列表', () => {
  const row = (id: string, state: string) => ({ id, name: `${id}.mkv`, path: `/115/${id}.mkv`, size: 1, state, revision: 1 })
  // Mirrors the server: without a state every candidate is returned.
  const all = [row('todo', 'pending'), row('redo', 'needs_output_reconciliation'), row('done', 'confirmed')]
  const serve = (rows: () => typeof all, pageSize = 25) => {
    handlers['GET /api/v1/library/candidates'] = ({ query }) => {
      const matched = rows().filter((r) => query.get('state') !== 'needs_confirmation' || r.state !== 'confirmed')
      const page = Number(query.get('page'))
      return { data: { items: matched.slice((page - 1) * pageSize, page * pageSize), total: matched.length, page, pageSize } }
    }
  }

  it('只列出仍需确认的候选，数量与列表一致', async () => {
    serve(() => all)
    renderPage({ tab: 'candidates' })
    expect(await screen.findByText('todo.mkv')).toBeInTheDocument()
    expect(screen.getByText('redo.mkv')).toBeInTheDocument()
    expect(screen.queryByText('done.mkv')).not.toBeInTheDocument()
    expect(screen.getByText('共 2 条候选等待确认或修正身份')).toBeInTheDocument()
  })

  it('当前页处理完后回到仍有内容的最后一页', async () => {
    serve(() => all)
    renderPage({ tab: 'candidates', page: 3 })
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({ search: { tab: 'candidates', page: 1 } })),
    )
  })
})
