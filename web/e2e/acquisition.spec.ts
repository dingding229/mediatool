import { expect, test } from '@playwright/test'
import { ensureLoggedIn, fulfillApiError, fulfillTyped } from './helpers/typed-route'

const SAMPLE_MEDIA = {
  id: 693134,
  title: '沙丘2',
  originalTitle: 'Dune: Part Two',
  mediaType: 'movie',
  year: '2024',
  overview: '保罗·厄崔迪与弗雷曼人结盟的故事。',
  posterPath: '',
}

const ALT_MEDIA = {
  id: 438631,
  title: '沙丘',
  originalTitle: 'Dune',
  mediaType: 'movie',
  year: '2021',
  overview: '第一部。',
  posterPath: '',
}

const SAMPLE_RUN = (
  id: string,
  media = SAMPLE_MEDIA,
  excluded = 3,
) => ({
  id,
  keyword: '沙丘2',
  state: 'succeeded' as const,
  total: 2,
  excluded,
  createdAt: '2026-12-02T04:00:00Z',
  media,
  sites: [{ accountId: 'site-1', name: '测试站点 A', state: 'succeeded' as const, count: 2, message: '' }],
  resources: [
    {
      id: 'res-1',
      accountId: 'site-1',
      siteName: '测试站点 A',
      torrentId: 't-1001',
      title: 'Dune.Part.Two.2024.2160p.WEB-DL.H265-TEST',
      size: 18 * 1024 ** 3,
      seeders: 120,
      leechers: 14,
      downloadFactor: 0,
      metadata: null,
    },
    {
      id: 'res-2',
      accountId: 'site-1',
      siteName: '测试站点 A',
      torrentId: 't-1002',
      title: 'Dune.Part.Two.2024.1080p.BluRay.x264-TEST',
      size: 11 * 1024 ** 3,
      seeders: 45,
      leechers: 5,
      downloadFactor: 1,
      metadata: null,
    },
  ],
})

test.describe('S4 Batch 3 Acquisition E2E (Search / Subscriptions / Downloads)', () => {
  test('1. 搜索全流程：提交→结果页→排序/排除过滤/身份修正→下载确认完整 TMDB ID 并提交→重新搜索传空 accountIds→返回旧页可用→模拟 5xx 不锁页（S1-05/15/16）', async ({
    page,
  }) => {
    await ensureLoggedIn(page)

    const postedBodies: Array<Record<string, unknown>> = []
    const resultQueries: string[] = []
    let downloadPayload: Record<string, unknown> | null = null
    let mediaUpdatePayload: Record<string, unknown> | null = null
    let activeMedia = SAMPLE_MEDIA
    let postCount = 0
    let failNextPost = false

    await page.route('**/api/v1/search/media?*', (route) =>
      fulfillTyped(route, '/api/v1/search/media', 'get', {
        data: {
          items: [SAMPLE_MEDIA, ALT_MEDIA],
          cached: false,
          cacheSeconds: 0,
          mediaType: 'movie',
          query: '沙丘2',
          originalQuery: '沙丘2',
          recognitionHint: {},
        },
      }),
    )

    await page.route('**/api/v1/search', (route) => {
      if (route.request().method() === 'POST') {
        postedBodies.push(route.request().postDataJSON() as Record<string, unknown>)
        if (failNextPost) {
          failNextPost = false
          return fulfillApiError(route, 500, 'internal_error', 'simulated 500')
        }
        postCount += 1
        return fulfillTyped(
          route,
          '/api/v1/search',
          'post',
          { data: { id: `run-e2e-${postCount}`, cached: false } },
          202,
        )
      }
      return fulfillTyped(route, '/api/v1/search', 'get', {
        data: [SAMPLE_RUN('run-e2e-1', activeMedia)],
      })
    })

    await page.route('**/api/v1/search/run-e2e-*/media', (route) => {
      mediaUpdatePayload = route.request().postDataJSON() as Record<string, unknown>
      activeMedia = ALT_MEDIA
      return fulfillTyped(route, '/api/v1/search/{id}/media', 'post', { data: ALT_MEDIA })
    })

    await page.route('**/api/v1/search/run-e2e-*', (route) => {
      const url = new URL(route.request().url())
      if (url.pathname.endsWith('/media')) return route.fallback()
      resultQueries.push(url.search)
      const id = url.pathname.split('/').pop() || 'run-e2e-1'
      return fulfillTyped(route, '/api/v1/search/{id}', 'get', { data: SAMPLE_RUN(id, activeMedia) })
    })

    await page.route('**/api/v1/downloads', (route) => {
      if (route.request().method() === 'POST') {
        downloadPayload = route.request().postDataJSON() as Record<string, unknown>
        return fulfillTyped(
          route,
          '/api/v1/downloads',
          'post',
          { data: { id: 'dl-created-1', state: 'queued', media: activeMedia } },
          202,
        )
      }
      return route.continue()
    })

    await page.goto('/search?tab=query')
    await expect(page.getByRole('heading', { level: 1, name: '搜索' })).toBeVisible()

    // TMDB 媒体搜索 -> 点击「搜索资源」立即跳转结果页
    await page.getByLabel('媒体名称').fill('沙丘2')
    await page.getByRole('button', { name: '搜索媒体' }).click()
    await expect(page.getByText('TMDB 693134')).toBeVisible()
    await page.getByRole('button', { name: '搜索资源' }).first().click()
    await expect(page).toHaveURL(/\/search\/results\/run-e2e-1/)

    // 结果页：检查资源卡片、排除提示（i29-search-identity）与服务端排序参数（t6/u3-search）
    await expect(page.getByText('Dune.Part.Two.2024.2160p.WEB-DL.H265-TEST')).toBeVisible()
    await expect(page.getByText('已按身份过滤排除 3 条不匹配资源')).toBeVisible()
    await page.getByRole('button', { name: '显示全部资源' }).click()
    await expect.poll(() => resultQueries.some((q) => q.includes('ignoreMediaIdentity=true'))).toBe(true)

    await page.getByRole('combobox', { name: '结果排序' }).click()
    await page.getByRole('option', { name: '促销优先' }).click()
    await expect.poll(() => resultQueries.some((q) => q.includes('sort=promotion_asc'))).toBe(true)

    // 下载确认弹窗完整展示 TMDB 693134 并提交 POST /api/v1/downloads（S1-16 / u3-search）
    await page.locator('main').getByRole('button', { name: '下载', exact: true }).first().click()
    const dlDialog = page.getByRole('dialog')
    await expect(dlDialog).toContainText('确认媒体身份与下载')
    await expect(dlDialog).toContainText('TMDB 693134')
    await dlDialog.getByRole('button', { name: '创建下载任务' }).click()
    await expect.poll(() => downloadPayload).toMatchObject({
      searchRunId: 'run-e2e-1',
      resourceId: 'res-1',
      tmdbId: 693134,
      mediaType: 'movie',
    })
    await expect(dlDialog).toContainText('下载任务已创建')
    await dlDialog.getByRole('button', { name: '关闭', exact: true }).click()

    // 修正搜索结果媒体身份（i29-search-identity）
    await page.getByRole('button', { name: '修正身份' }).click()
    const idDialog = page.getByRole('dialog')
    await idDialog.getByRole('button', { name: '查询' }).click()
    await idDialog.getByRole('button', { name: /TMDB 438631/ }).click()
    await expect.poll(() => mediaUpdatePayload).toEqual({ id: 438631, mediaType: 'movie' })
    await expect(page.getByText('TMDB 438631')).toBeVisible()

    // 重新搜索：传 accountIds: []，跳转新结果页；返回旧页时按钮依然可用（S1-15）
    await page.getByRole('button', { name: '重新搜索' }).click()
    await expect(page).toHaveURL(/\/search\/results\/run-e2e-2/)
    expect(postedBodies[1]?.accountIds).toEqual([])
    expect(postedBodies[1]?.refresh).toBe(true)

    await page.goBack()
    await expect(page).toHaveURL(/\/search\/results\/run-e2e-1/)
    await expect(page.getByRole('button', { name: '重新搜索' })).toBeEnabled()

    // 模拟 5xx：显示「请求结果未知」+「核对搜索历史」，按钮不锁页且再次点击一次即生效（S1-05）
    await page.goto('/search?tab=query')
    await page.getByRole('button', { name: '站点直搜' }).click()
    await page.getByLabel('资源关键词').fill('沙丘2')
    failNextPost = true
    await page.getByRole('button', { name: '开始搜索' }).click()
    await expect(page.getByText('请求结果未知')).toBeVisible()
    await expect(page.getByRole('button', { name: '核对搜索历史' })).toBeVisible()
    await expect(page.getByRole('button', { name: '开始搜索' })).toBeEnabled()

    // 按钮未锁定：再次点击立即成功跳转
    await page.getByRole('button', { name: '开始搜索' }).click()
    await expect(page).toHaveURL(/\/search\/results\/run-e2e-3/)

    // 375px 无横向滚动
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/search?tab=query')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })

  test('2. 订阅页增改删、范围/状态筛选、立即执行、运行决策明细、Cron 最小间隔与计划已结束（i5/i6/t9/i15-subscriptions/subscriptions-redesign）', async ({
    page,
  }) => {
    await ensureLoggedIn(page)

    const listQueries: string[] = []
    let evaluateCalled = false
    let subs: Array<{
      id: string
      title: string
      enabled: boolean
      intervalMinutes: number
      lastState: string
      lastMessage: string
      nextRunAt: string | null
      revision: number
      source: string
      updatedAt: string
      media: typeof SAMPLE_MEDIA
      rules: Record<string, unknown>
    }> = [
      {
        id: 'sub-ended',
        title: '已结束计划示例',
        enabled: true,
        intervalMinutes: 30,
        lastState: 'succeeded',
        lastMessage: '',
        nextRunAt: null,
        revision: 1,
        source: 'search',
        updatedAt: '2026-12-02T04:00:00Z',
        media: SAMPLE_MEDIA,
        rules: {
          accountIds: [],
          keyword: '沙丘2',
          resolution: '2160p',
          freeOnly: true,
          include: [],
          exclude: [],
          includeHistory: false,
          minSize: 0,
          maxSize: 0,
          minSeeders: 1,
          season: 0,
          episodes: [],
        },
      },
    ]

    await page.route('**/api/v1/subscriptions?*', (route) => {
      listQueries.push(new URL(route.request().url()).search)
      return fulfillTyped(route, '/api/v1/subscriptions', 'get', {
        data: { items: subs, total: subs.length, page: 1, pageSize: 25 },
      })
    })
    await page.route('**/api/v1/subscriptions', (route) => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON() as {
          enabled?: boolean
          intervalMinutes?: number
          cron?: string
          tmdbId?: number
          rules: Record<string, unknown>
        }
        const created = {
          id: 'sub-new-1',
          title: '新订阅电影',
          enabled: Boolean(body.enabled),
          intervalMinutes: Number(body.intervalMinutes ?? 30),
          cron: body.cron ?? '',
          lastState: '',
          lastMessage: '',
          nextRunAt: '2026-12-02T05:00:00Z',
          revision: 1,
          source: 'search',
          updatedAt: '2026-12-02T04:00:00Z',
          media: { ...SAMPLE_MEDIA, id: Number(body.tmdbId ?? 693134), title: '新订阅电影' },
          rules: body.rules,
        }
        subs = [created, ...subs]
        return fulfillTyped(route, '/api/v1/subscriptions', 'post', { data: created }, 201)
      }
      return fulfillTyped(route, '/api/v1/subscriptions', 'get', {
        data: { items: subs, total: subs.length, page: 1, pageSize: 25 },
      })
    })
    await page.route('**/api/v1/subscriptions/*/history?*', (route) =>
      fulfillTyped(route, '/api/v1/subscriptions/{id}/history', 'get', {
        data: {
          items: [
            {
              id: 'sub-run-1',
              subscriptionId: 'sub-ended',
              createdAt: '2026-12-02T04:10:00Z',
              finishedAt: '2026-12-02T04:10:05Z',
              preview: false,
              state: 'succeeded',
              decisions: [],
            },
          ],
          total: 1,
          page: 1,
          pageSize: 25,
        },
      }),
    )
    await page.route('**/api/v1/subscription-runs/sub-run-1', (route) =>
      fulfillTyped(route, '/api/v1/subscription-runs/{id}', 'get', {
        data: {
          id: 'sub-run-1',
          subscriptionId: 'sub-ended',
          preview: false,
          state: 'succeeded',
          decisions: [
            {
              id: 'dec-1',
              title: 'Dune.Part.Two.2024.2160p.WEB-DL-TEST',
              action: 'download',
              reasons: ['分辨率匹配 2160p', '免费促销满足条件'],
              episodes: [],
              checks: [],
            },
          ],
        },
      }),
    )
    await page.route('**/api/v1/subscriptions/*/evaluate', (route) => {
      evaluateCalled = true
      return fulfillTyped(
        route,
        '/api/v1/subscriptions/{id}/evaluate',
        'post',
        { data: { id: 'sub-run-1' } },
        202,
      )
    })
    await page.route('**/api/v1/subscriptions/*', (route) => {
      const url = new URL(route.request().url())
      const parts = url.pathname.split('/')
      const method = route.request().method()
      const id = parts[parts.length - 1]
      if (method === 'PUT') {
        const body = route.request().postDataJSON() as Record<string, unknown>
        subs = subs.map((s) => (s.id === id ? { ...s, ...body, revision: s.revision + 1 } : s))
        const updated = subs.find((s) => s.id === id)!
        return fulfillTyped(route, '/api/v1/subscriptions/{id}', 'put', { data: updated })
      }
      if (method === 'DELETE') {
        subs = subs.filter((s) => s.id !== id)
        return fulfillTyped(route, '/api/v1/subscriptions/{id}', 'delete', { data: { archived: false } })
      }
      return route.continue()
    })
    await page.route('**/api/v1/scheduling/cron/preview', (route) => {
      const { expression } = route.request().postDataJSON() as { expression: string }
      if (expression === '0 */1 * * * * *') {
        return fulfillApiError(route, 400, 'invalid_cron', 'Cron 执行间隔小于允许的最小间隔')
      }
      if (expression === '0 0 0 1 1 * 2020') {
        return fulfillTyped(route, '/api/v1/scheduling/cron/preview', 'post', {
          data: {
            timezone: 'Asia/Shanghai',
            fieldCount: 7,
            serverNow: '2026-12-02T04:00:00Z',
            minimumIntervalSeconds: 300,
            exhausted: true,
            next: [],
          },
        })
      }
      return fulfillTyped(route, '/api/v1/scheduling/cron/preview', 'post', {
        data: {
          timezone: 'Asia/Shanghai',
          fieldCount: 5,
          serverNow: '2026-12-02T04:00:00Z',
          minimumIntervalSeconds: 300,
          exhausted: false,
          next: ['2026-12-02T10:35:00+08:00'],
        },
      })
    })

    await page.goto('/subscriptions?tab=list')
    await expect(page.getByRole('heading', { level: 1, name: '订阅' })).toBeVisible()
    // T9: nextRunAt === null 显式显示「计划已结束」
    await expect(page.getByText(/计划已结束/)).toBeVisible()

    // 状态与范围筛选透传后端查询参数
    await page.getByRole('combobox', { name: '订阅状态筛选' }).click()
    await page.getByRole('option', { name: '已启用' }).click()
    await expect.poll(() => listQueries.some((q) => q.includes('status=enabled'))).toBe(true)

    await page.getByRole('combobox', { name: '订阅范围' }).click()
    await page.getByRole('option', { name: '已归档' }).click()
    await expect.poll(() => listQueries.some((q) => q.includes('view=history'))).toBe(true)
    await page.getByRole('combobox', { name: '订阅范围' }).click()
    await page.getByRole('option', { name: '当前订阅' }).click()

    // 立即执行 & 查看运行决策明细（subscriptions-redesign）
    await page.getByRole('button', { name: '立即执行' }).first().click()
    await expect.poll(() => evaluateCalled).toBe(true)
    await page.getByRole('button', { name: '记录' }).first().click()
    await expect(page.getByRole('button', { name: '查看决策明细' })).toBeVisible()
    await page.getByRole('button', { name: '查看决策明细' }).click()
    await expect(page.getByRole('dialog')).toContainText('分辨率匹配 2160p')
    await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
    await page.getByRole('tab', { name: /订阅列表/ }).click()

    // 新建订阅 + Cron 校验（最小间隔拒绝、计划已结束拒绝、每天 HH:mm 通过）
    await page.getByRole('button', { name: '新建订阅' }).click()
    await page.getByLabel('或直接填写 TMDB ID').fill('693134')
    await page.getByLabel('资源匹配关键词').fill('沙丘2')
    await page.getByRole('button', { name: '展开 Cron 调度时间预设与校验' }).click()

    await page.getByRole('combobox', { name: '订阅调度时间预设' }).click()
    await page.getByRole('option', { name: '自定义' }).click()
    await page.getByLabel('订阅调度时间自定义 Cron').fill('0 */1 * * * * *')
    await expect(page.getByText(/最小间隔/)).toBeVisible()
    await expect(page.getByRole('button', { name: '保存订阅' })).toBeDisabled()

    await page.getByLabel('订阅调度时间自定义 Cron').fill('0 0 0 1 1 * 2020')
    await expect(page.getByText(/计划已结束（未来无可执行时间）/)).toBeVisible()
    await expect(page.getByRole('button', { name: '保存订阅' })).toBeDisabled()

    await page.getByRole('combobox', { name: '订阅调度时间预设' }).click()
    await page.getByRole('option', { name: '每天某个时刻' }).click()
    await page.getByLabel('订阅调度时间执行时刻').fill('10:35')
    await expect(page.getByText(/下次执行时间/)).toBeVisible()
    await expect(page.getByRole('button', { name: '保存订阅' })).toBeEnabled()

    await page.getByRole('button', { name: '保存订阅' }).click()
    await expect(page.getByText('新订阅电影')).toBeVisible()
    // S10: Cron 已随保存请求落库并回读显示
    await expect(page.getByTestId('sub-cron-sub-new-1')).toContainText('35 10 * * *')

    // S10: 规则预演直接弹窗展示决策结果
    await page.getByRole('button', { name: '规则预演' }).first().click()
    await expect(page.getByRole('dialog')).toContainText('分辨率匹配 2160p')
    await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()

    // 切换启停 & 删除走 ConfirmDialog
    await page.getByRole('switch', { name: '切换 新订阅电影 启停' }).click()
    await page.getByRole('button', { name: '删除' }).first().click()
    await expect(page.getByText('确认删除订阅？')).toBeVisible()
    await page.getByRole('button', { name: '确认删除' }).click()
    await expect(page.getByText('新订阅电影')).toHaveCount(0)
  })

  test('3. 下载页分页条数严格匹配（第 1 页 25 条、第 2 页 7 条、页头共 32 项）、同步/清理/上传控制/手动提交与 375px 无横向滚动（A2 / S1-16 / u3-downloads）', async ({
    page,
  }) => {
    await ensureLoggedIn(page)

    let syncCalled = false
    let cleanupPayload: Record<string, unknown> | null = null
    let transferControlPayload: Record<string, unknown> | null = null
    let manualPayload: Record<string, unknown> | null = null

    const all32Tasks = Array.from({ length: 32 }, (_, i) => ({
      id: `dl-${i + 1}`,
      resourceId: `res-${i + 1}`,
      siteName: '测试站点 A',
      resourceSize: 4 * 1024 ** 3,
      downloadSpeed: 12 * 1024 ** 2,
      seeds: 30,
      peers: 5,
      progress: i === 0 || i === 2 ? 1 : 0.65,
      state: i === 0 || i === 2 ? 'imported' : 'downloading',
      cleanupState: i === 2 ? 'blocked' : '',
      cleanupMessage: i === 2 ? '云端校验/入库证据不完整，不清理' : '',
      category: 'movie',
      createdAt: '2026-12-02T04:00:00Z',
      downloadPath: '/downloads',
      endpoint: 'http://127.0.0.1:18086',
      infoHash: `hash-${i + 1}`,
      localPath: '/tmp',
      message: '',
      qbState: i === 0 || i === 2 ? 'uploading' : 'downloading',
      seedingState: '',
      sourceControlRevision: 1,
      sourceRecoveryRequired: false,
      flow: { phase: 'download' as const, retryable: false, nextAction: '', reason: '' },
      media: { ...SAMPLE_MEDIA, title: `测试电影 #${i + 1}` },
    }))

    await page.route('**/api/v1/downloads?*', (route) => {
      const url = new URL(route.request().url())
      const p = Number(url.searchParams.get('page') || '1')
      const ps = Number(url.searchParams.get('pageSize') || '25')
      const start = (p - 1) * ps
      return fulfillTyped(route, '/api/v1/downloads', 'get', {
        data: { items: all32Tasks.slice(start, start + ps), total: all32Tasks.length, page: p, pageSize: ps },
      })
    })
    await page.route('**/api/v1/downloads/sync', (route) => {
      syncCalled = true
      return fulfillTyped(route, '/api/v1/downloads/sync', 'post', { data: { message: '已同步 32 条下载任务' } })
    })
    await page.route('**/api/v1/downloads/*/cleanup', (route) => {
      cleanupPayload = route.request().postDataJSON() as Record<string, unknown>
      return fulfillTyped(
        route,
        '/api/v1/downloads/{id}/cleanup',
        'post',
        { data: { queued: true } },
        202,
      )
    })
    await page.route('**/api/v1/transfers?*', (route) =>
      fulfillTyped(route, '/api/v1/transfers', 'get', {
        data: {
          items: [
            {
              id: 'tr-1',
              assetId: 'a-1',
              taskId: 'dl-1',
              destination: '/115/Movies/Dune.Part.Two.2024.mkv',
              bytes: 5 * 1024 ** 3,
              total: 10 * 1024 ** 3,
              hashBytes: 0,
              controlRevision: 1,
              phase: 'upload',
              processingProgress: 50,
              processingStage: '上传中',
              state: 'uploading',
              message: '',
              flow: { phase: 'execute', retryable: true, nextAction: '', reason: '' },
            },
          ],
          total: 28,
          page: 1,
          pageSize: 25,
        },
      }),
    )
    await page.route('**/api/v1/transfers/*/control', (route) => {
      transferControlPayload = route.request().postDataJSON() as Record<string, unknown>
      return fulfillTyped(route, '/api/v1/transfers/{id}/control', 'post', {
        data: {
          id: 'tr-1',
          assetId: 'a-1',
          taskId: 'dl-1',
          destination: '/115/Movies/Dune.Part.Two.2024.mkv',
          bytes: 5 * 1024 ** 3,
          total: 10 * 1024 ** 3,
          hashBytes: 0,
          controlRevision: 2,
          phase: 'upload',
          processingProgress: 50,
          processingStage: '已暂停',
          state: 'paused',
          message: '',
          flow: { phase: 'execute', retryable: true, nextAction: '', reason: '' },
        },
      })
    })
    await page.route('**/api/v1/downloads/manual?*', (route) =>
      fulfillTyped(route, '/api/v1/downloads/manual', 'get', {
        data: { items: [], total: 0, page: 1, pageSize: 25 },
      }),
    )
    await page.route('**/api/v1/downloads/manual', (route) => {
      if (route.request().method() === 'POST') {
        manualPayload = route.request().postDataJSON() as Record<string, unknown>
        return fulfillTyped(
          route,
          '/api/v1/downloads/manual',
          'post',
          { data: { id: 'manual-1', state: 'queued', media: SAMPLE_MEDIA } },
          202,
        )
      }
      return route.continue()
    })

    await page.goto('/downloads?tab=tasks')
    await expect(page.getByRole('heading', { level: 1, name: '下载' })).toBeVisible()

    // A2 / S1-16: 32 条数据，pageSize=25 -> 第 1 页精确渲染 25 条，页头显示「共 32 项」
    await expect(page.getByText(/共 32 项/).first()).toBeVisible()
    await expect(page.getByTestId('download-task-row')).toHaveCount(25)
    // S9: 未入库任务禁用清理；被阻止任务展示原因与「重试清理」
    await expect(page.getByTestId('download-task-row').nth(1).getByRole('button', { name: '清理本地与种子' })).toBeDisabled()
    await expect(page.getByTestId('download-task-row').nth(2)).toContainText('清理被阻止')
    await expect(page.getByTestId('download-task-row').nth(2)).toContainText('云端校验/入库证据不完整')
    await expect(page.getByTestId('download-task-row').nth(2).getByRole('button', { name: '重试清理' })).toBeEnabled()

    // 同步与清理确认（u3-downloads + S9: H&R 默认未勾选，用户显式勾选后提交）
    await page.getByRole('button', { name: '同步下载任务' }).click()
    await expect.poll(() => syncCalled).toBe(true)

    await page.getByTestId('download-task-row').first().getByRole('button', { name: '清理本地与种子' }).click()
    const cleanDlg = page.getByRole('dialog')
    await expect(cleanDlg).toContainText('确认清理本地下载与种子？')
    await expect(cleanDlg).toContainText('H&R')
    const hrCheckbox = cleanDlg.getByRole('checkbox')
    await expect(hrCheckbox).not.toBeChecked()
    await hrCheckbox.check()
    await cleanDlg.getByRole('button', { name: '确认提交清理' }).click()
    await expect.poll(() => cleanupPayload).toEqual({ confirm: true, hrSatisfied: true })

    // 翻至第 2 页 -> 精确渲染 32 - 25 = 7 条（A2）
    await page.getByRole('button', { name: '下一页' }).click()
    await expect(page).toHaveURL(/page=2/)
    await expect(page.getByTestId('download-task-row')).toHaveCount(7)

    // 切换到上传入库：页头显示后端真实总数「共 28 项」+ 上传暂停确认发送 control
    await page.getByRole('tab', { name: /上传入库/ }).click()
    await expect(page.getByText(/共 28 项/).first()).toBeVisible()
    await page.getByRole('button', { name: '暂停' }).first().click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认执行' }).click()
    await expect.poll(() => transferControlPayload).toEqual({ action: 'pause' })

    // 切换到手动添加：提交磁力链接
    await page.getByRole('tab', { name: /手动添加/ }).click()
    await page.getByLabel('磁力或种子链接').fill('magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567')
    await page.getByRole('button', { name: '提交下载' }).click()
    await expect.poll(() => manualPayload).toEqual({
      url: 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567',
    })

    // 375px 无横向滚动
    await page.setViewportSize({ width: 375, height: 812 })
    await page.getByRole('tab', { name: /下载任务/ }).click()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })
})
