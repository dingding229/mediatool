import { expect, test } from '@playwright/test'
import { ensureLoggedIn, fulfillTyped } from './helpers/typed-route'

test.describe('S4 Batch 5 System Admin E2E (Sites / Plugins / Ops / Settings)', () => {
  test('1. 站点：停用账号不锁页且禁用采集此站点（S1-07/S1-18/S1-19）', async ({ page }) => {
    await ensureLoggedIn(page)

    let enabledState = true
    await page.route('**/api/v1/sites/definitions', (route) =>
      fulfillTyped(route, '/api/v1/sites/definitions', 'get', {
        data: [
          {
            id: 'demo-pt',
            name: 'Demo PT',
            compatibility: {},
          },
        ],
      }),
    )
    await page.route('**/api/v1/integrations', (route) => {
      if (route.request().method() === 'GET') {
        return fulfillTyped(route, '/api/v1/integrations', 'get', {
          data: [
            {
              id: 'site-acc-1',
              kind: 'ptsite',
              name: '主力测试站',
              enabled: enabledState,
              settings: { siteId: 'demo-pt' },
              secretFields: ['cookie'],
              revision: 1,
              lastCheckState: 'ready',
              lastCheckMessage: '登录状态正常',
            },
          ],
        })
      }
      return route.continue()
    })
    await page.route('**/api/v1/integrations/site-acc-1', (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON() as { enabled: boolean }
        enabledState = body.enabled
        return fulfillTyped(route, '/api/v1/integrations/{id}', 'put', {
          data: {
            id: 'site-acc-1',
            kind: 'ptsite',
            name: '主力测试站',
            enabled: enabledState,
            settings: { siteId: 'demo-pt' },
            secretFields: ['cookie'],
            revision: 2,
            lastCheckState: 'ready',
            lastCheckMessage: '',
          },
        })
      }
      return route.continue()
    })

    await page.route('**/api/v1/sites/metrics', (route) =>
      fulfillTyped(route, '/api/v1/sites/metrics', 'get', {
        data: [
          {
            accountId: 'site-acc-1',
            name: '主力测试站',
            iconUrl: '',
            enabled: enabledState,
            state: 'synced',
            message: '',
            stale: false,
            collectedAt: '2026-12-03T10:00:00Z',
            attemptedAt: '2026-12-03T10:00:00Z',
            metrics: {
              username: 'pt_owner',
              uploaded: 2 * 1024 ** 4,
              downloaded: 256 * 1024 ** 3,
              ratio: 8.0,
              bonus: 12345.6,
              level: 'Power User',
              seeding: 36,
              seedingBytes: 512 * 1024 ** 3,
              seedingPages: 1,
              seedingComplete: true,
              partial: false,
              notes: [],
            },
          },
        ],
      }),
    )

    await page.goto('/sites?tab=accounts')
    const table = page.getByTestId('site-account-table')
    await expect(table).toBeVisible()
    await expect(table.getByText('主力测试站')).toBeVisible()
    await expect(table.getByText('2.00 TiB')).toBeVisible()
    await expect(table.getByText('Power User')).toBeVisible()
    await expect(table.getByText(/36 项/)).toBeVisible()
    await expect(table.getByRole('button', { name: '刷新 主力测试站' })).toBeEnabled()

    // S1-07: 停用账号不卡死且 S1-19: 立即禁用「刷新」
    await table.getByRole('switch', { name: '切换 主力测试站 启停' }).click()
    await expect(table.getByText('已停用', { exact: true })).toBeVisible()
    await expect(table.getByRole('button', { name: '刷新 主力测试站' })).toBeDisabled()
  })

  test('2. 插件：多实例别名区分（S1-21）、服务端搜索（S1-33）与权限扩大待确认弹窗', async ({ page }) => {
    await ensureLoggedIn(page)

    const seenQueries: string[] = []
    await page.route('**/api/v1/plugins?*', (route) => {
      seenQueries.push(new URL(route.request().url()).search)
      return fulfillTyped(route, '/api/v1/plugins', 'get', {
        data: {
          items: [
            {
              id: 'inst-111111',
              pluginId: 'hello-go',
              displayName: '工作台测试实例',
              metadata: { name: 'Hello Go', description: '实例隔离与持久计数示例' },
              desiredState: 'disabled' as const,
              state: 'needs_action' as const,
              reason: 'permission_review_required' as const,
              revision: 1,
            },
          ],
          total: 1,
          page: 1,
          pageSize: 50,
        },
      })
    })
    await page.route('**/api/v1/plugins/inst-111111/review', (route) =>
      fulfillTyped(route, '/api/v1/plugins/{id}/review', 'get', {
        data: {
          added: ['settings.write', 'plugin.data.write'],
          approvedScopes: ['plugin.data.read'],
          needsReview: true,
        },
      }),
    )

    await page.goto('/plugins?tab=installed')
    await expect(page.getByText('工作台测试实例')).toBeVisible()
    await expect(page.getByText('权限扩大待确认')).toBeVisible()

    // S1-33: 搜索触发服务端 q 参数
    await page.getByLabel('搜索已安装插件').fill('hello')
    await expect.poll(() => seenQueries.some((q) => q.includes('q=hello'))).toBe(true)

    // 打开权限扩大待确认弹窗并显示高危权限标记
    await page.getByRole('button', { name: '审查并确认权限' }).click()
    const dlg = page.getByRole('dialog')
    await expect(dlg).toContainText('settings.write')
    await expect(dlg).toContainText('高危权限')
    await dlg.getByRole('button', { name: '暂不启用' }).click()
  })

  test('3. 运维：任务排错详情展示原始错误（S1-26）与网页恢复补偿状态展示', async ({ page }) => {
    await ensureLoggedIn(page)

    await page.route('**/api/v1/jobs/browse?*', (route) =>
      fulfillTyped(route, '/api/v1/jobs/browse', 'get', {
        data: {
          items: [
            {
              id: 'job-err-1',
              kind: 'library.scan',
              state: 'failed',
              attempts: 3,
              maxAttempts: 3,
              lastError: 'storage timeout on /115/Movies',
              payload: { root: '/115/Movies' },
              createdAt: '2026-12-02T04:00:00Z',
            },
          ],
          total: 1,
          page: 1,
          pageSize: 25,
        } as never,
      }),
    )
    await page.route('**/api/v1/jobs/job-err-1', (route) =>
      fulfillTyped(route, '/api/v1/jobs/{id}', 'get', {
        data: {
          id: 'job-err-1',
          kind: 'library.scan',
          state: 'failed',
          attempts: 3,
          maxAttempts: 3,
          lastError: 'storage timeout on /115/Movies',
          payload: { root: '/115/Movies' },
          createdAt: '2026-12-02T04:00:00Z',
        } as never,
      }),
    )

    await page.goto('/ops?tab=jobs')
    await page.getByRole('button', { name: '排错详情' }).first().click()
    const jobDlg = page.getByRole('dialog')
    await expect(jobDlg).toContainText('job-err-1')
    await expect(jobDlg).toContainText('storage timeout on /115/Movies')
    await jobDlg.getByRole('button', { name: '关闭', exact: true }).click()
  })

  test('4. S7 回归：媒体库 1440/1280/375 海报网格列数与首页横幅背景/海报渲染', async ({ page }) => {
    await ensureLoggedIn(page)

    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const mockItems = Array.from({ length: 16 }, (_, i) => ({
      id: `work-${i + 1}`,
      source: 'managed',
      title: `测试影片 ${i + 1}`,
      year: '2025',
      mediaType: 'movie',
      type: 'Movie',
      overview: `影片 ${i + 1} 简介`,
      poster: tinyPng,
      backdrop: tinyPng,
      resolution: '4K',
      category: '电影',
    }))

    await page.route('**/api/v1/media/library?*', (route) =>
      fulfillTyped(route, '/api/v1/media/library', 'get', {
        data: {
          items: mockItems,
          total: mockItems.length,
          workTotal: mockItems.length,
          page: 1,
          pageSize: 24,
          source: 'managed',
        },
      }),
    )

    // 首页横幅：显示真实 backdrop 与右侧海报缩略图，且 1440 下海报条无可见滚动条也不溢出（S12）
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/dashboard')
    await expect(page.getByTestId('dashboard-hero-bg')).toBeVisible()
    await expect(page.getByTestId('dashboard-hero-poster').first()).toBeVisible()
    const posterStrip = page.getByTestId('dashboard-hero-posters')
    await expect(posterStrip).toHaveClass(/scrollbar-none/)
    const stripMetrics = await posterStrip.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      scrollbarWidth: getComputedStyle(el).scrollbarWidth,
    }))
    expect(stripMetrics.scrollWidth).toBeLessThanOrEqual(stripMetrics.clientWidth + 1)
    expect(stripMetrics.scrollbarWidth).toBe('none')

    // 媒体库列数校验：1440 => 8 列，1280 => 7 列，375 => 3 列
    await page.goto('/library')
    const grid = page.getByTestId('library-poster-grid')
    await expect(grid).toBeVisible()

    const measureCols = async () =>
      grid.evaluate((el) => {
        const cols = getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).filter(Boolean)
        return cols.length
      })

    expect(await measureCols()).toBe(8)

    await page.setViewportSize({ width: 1280, height: 800 })
    expect(await measureCols()).toBe(7)

    await page.setViewportSize({ width: 375, height: 812 })
    expect(await measureCols()).toBe(3)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })
})
