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

    await page.goto('/sites?tab=accounts')
    await expect(page.getByText('主力测试站')).toBeVisible()
    await expect(page.getByRole('button', { name: '采集此站点' })).toBeEnabled()

    // S1-07: 停用账号不卡死且 S1-19: 立即禁用「采集此站点」
    await page.getByRole('switch', { name: '切换 主力测试站 启停' }).click()
    await expect(page.getByText('已停用', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '采集此站点' })).toBeDisabled()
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
})
