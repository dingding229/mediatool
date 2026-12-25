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

describe('OrganizePage 定时扫描计划', () => {
  const path = '/api/v1/library/scan-schedules'
  const plan = {
    id: 'sch-1',
    root: '/115/TV',
    cron: '0 */6 * * *',
    enabled: true,
    watchChanges: false,
    revision: 4,
    nextRunAt: '2026-12-26T00:00:00Z',
    lastError: '',
    watchState: 'disabled',
    watchMessage: '',
  }

  it('新建计划时提交变化推送选择并说明负载', async () => {
    handlers[`GET ${path}`] = () => ({ data: [] })
    handlers[`POST ${path}`] = () => ({ data: plan })
    renderPage({ tab: 'scans' })
    fireEvent.change(await screen.findByLabelText('定时扫描目录'), { target: { value: '/115/TV' } })
    fireEvent.click(screen.getByLabelText(/变化推送/))
    expect(screen.getByText(/至少间隔 15 分钟/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '保存扫描计划' }))
    await waitFor(() => expect(sent('POST', path)).toHaveLength(1))
    expect(sent('POST', path)[0]!.body).toEqual({
      root: '/115/TV',
      cron: '0 */6 * * *',
      enabled: true,
      watchChanges: true,
    })
  })

  it('停用已有计划时带上编号与版本，其余设置不变', async () => {
    handlers[`GET ${path}`] = () => ({ data: [{ ...plan, watchChanges: true }] })
    handlers[`POST ${path}`] = () => ({ data: { ...plan, enabled: false } })
    renderPage({ tab: 'scans' })
    fireEvent.click(await screen.findByRole('button', { name: '停用 /115/TV' }))
    await waitFor(() => expect(sent('POST', path)).toHaveLength(1))
    expect(sent('POST', path)[0]!.body).toEqual({
      id: 'sch-1',
      revision: 4,
      root: '/115/TV',
      cron: '0 */6 * * *',
      enabled: false,
      watchChanges: true,
    })
  })

  it('编辑遇到版本冲突时保留草稿、提示最新内容，再次保存用新版本', async () => {
    let current = plan
    handlers[`GET ${path}`] = () => ({ data: [current] })
    handlers[`POST ${path}`] = ({ body }) => {
      if (body?.revision === 4) {
        current = { ...plan, revision: 5, cron: '0 3 * * *' }
        return { status: 409, error: { code: 'schedule_changed', message: '扫描计划已被修改' } }
      }
      return { data: current }
    }
    renderPage({ tab: 'scans' })
    fireEvent.click(await screen.findByRole('button', { name: '编辑 /115/TV' }))
    expect(screen.getByLabelText('定时扫描目录')).toHaveAttribute('readonly')
    fireEvent.change(screen.getByLabelText('定时扫描 Cron'), { target: { value: '*/30 * * * *' } })
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))

    const alert = await screen.findByTestId('schedule-conflict')
    expect(alert).toHaveTextContent('0 3 * * *')
    expect(screen.getByLabelText('定时扫描 Cron')).toHaveValue('*/30 * * * *')
    expect(sent('POST', path)).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(sent('POST', path)).toHaveLength(2))
    expect(sent('POST', path)[1]!.body).toMatchObject({ id: 'sch-1', revision: 5, cron: '*/30 * * * *' })
  })
})

describe('OrganizePage 历史记录操作', () => {
  const entry = (kind: string, state: string, extra: Record<string, unknown> = {}) => ({
    id: `${kind}-1`,
    kind,
    state,
    source: `/115/${kind}`,
    destination: '',
    message: '',
    media: { title: '' },
    updatedAt: '2026-12-25T00:00:00Z',
    createdAt: '2026-12-25T00:00:00Z',
    ...extra,
  })
  const show = async (item: Record<string, unknown>) => {
    handlers['GET /api/v1/library/activity'] = () => ({ data: { ...emptyPage, items: [item], total: 1 } })
    renderPage({ tab: 'history' })
    await screen.findByText('共 1 条记录')
  }
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

  it('输出冲突可以重试修复', async () => {
    await show(entry('output', 'conflict'))
    expect(screen.getByText('文件冲突')).toBeInTheDocument()
    click('重试修复')
    await waitFor(() => expect(sent('POST', '/api/v1/library/artifact-repairs/output-1/retry')).toHaveLength(1))
  })

  it('失败的扫描不再误用资料修复接口，而是重新扫描该目录', async () => {
    await show(entry('scan', 'failed'))
    expect(screen.queryByRole('button', { name: '重试修复' })).not.toBeInTheDocument()
    handlers['POST /api/v1/library/scans'] = () => ({ status: 202, data: { id: 'scan-2' } })
    click('重新扫描')
    await waitFor(() => expect(sent('POST', '/api/v1/library/scans')[0]?.body).toEqual({ root: '/115/scan' }))
  })

  it('STRM 修复中断时用批次摘要继续修复', async () => {
    await show(entry('strmRepair', 'needs_reconcile'))
    handlers['GET /api/v1/strm/repairs/strmRepair-1'] = () => ({ data: { id: 'strmRepair-1', digest: 'dig' } })
    click('继续修复')
    await waitFor(() =>
      expect(sent('POST', '/api/v1/strm/repairs/strmRepair-1/retry')[0]?.body).toEqual({ confirm: true, digest: 'dig' }),
    )
  })

  it('上传失败跳转到上传任务处理', async () => {
    await show(entry('transfer', 'failed'))
    click('前往上传任务')
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/downloads', search: { tab: 'uploads' } })),
    )
    expect(screen.queryByRole('button', { name: '移除' })).not.toBeInTheDocument()
  })

  it.each([
    ['output', 'applied'],
    ['output', 'pending'],
    ['scan', 'running'],
    ['cleanup', 'succeeded'],
    ['strmRepair', 'succeeded'],
  ])('%s/%s 没有可用操作时不显示按钮', async (kind, state) => {
    await show(entry(kind, state))
    for (const name of [/重试/, /修复/, /扫描$/, /核对/, /前往/, '移除']) {
      expect(within(screen.getByTestId('history-row')).queryByRole('button', { name })).not.toBeInTheDocument()
    }
  })
})
