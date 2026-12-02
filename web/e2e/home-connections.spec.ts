import { expect, test, type Page } from '@playwright/test'

const ADMIN_USER = process.env.E2E_ADMIN_USERNAME || 'e2e_admin'
const ADMIN_PASS = process.env.E2E_ADMIN_PASSWORD || 'e2e_password_1234'
const INIT_TOKEN = process.env.E2E_ADMIN_INITIALIZATION_TOKEN || ''

async function ensureLoggedIn(page: Page) {
  await page.goto('/login')
  const setupRes = await page.request.get('/api/v1/auth/setup')
  const setupBody = await setupRes.json()
  if (setupBody?.data?.registrationOpen) {
    await page.getByLabel('初始化令牌').fill(INIT_TOKEN)
    await page.getByLabel('管理员用户名').fill(ADMIN_USER)
    await page.getByLabel('设置密码').fill(ADMIN_PASS)
    await page.getByLabel('确认密码').fill(ADMIN_PASS)
    await page.getByRole('button', { name: '完成初始化并进入' }).click()
  } else {
    await page.getByLabel('用户名').fill(ADMIN_USER)
    await page.getByLabel('密码').fill(ADMIN_PASS)
    await page.getByRole('button', { name: '登录工作台' }).click()
  }
  await expect(page).toHaveURL(/\/dashboard/)
}

test.describe.serial('S4 Batch 2: 首页 + 连接 E2E', () => {
  test('1. 首页 5 步引导（未完成/全部完成自动收起）、银幕收起持久与 STRM 链接（S1-01/S1-11）', async ({ page }) => {
    await ensureLoggedIn(page)

    // 初始状态下 5 步引导展开
    await expect(page.getByText('开始配置工作台')).toBeVisible()
    await expect(page.getByText('1. 连接 115 / CloudDrive2')).toBeVisible()

    // 银幕横幅收起并刷新保持
    await page.getByRole('region', { name: '最近入库银幕' }).getByRole('button', { name: '收起' }).click()
    await expect(page.getByText('最近入库银幕已收起')).toBeVisible()
    await page.reload()
    await expect(page.getByText('最近入库银幕已收起')).toBeVisible()
    await page.getByRole('button', { name: '展开银幕' }).click()

    // 全部 5 步完成时自动收起为一行「配置已完成（5 / 5）」
    await page.route('**/api/v1/dashboard/summary', (route) =>
      route.fulfill({
        json: {
          data: {
            onboarding: {
              steps: [
                { key: 'storage', done: true },
                { key: 'downloader', done: true },
                { key: 'tmdb', done: true },
                { key: 'sites', done: true },
                { key: 'classification', done: true },
              ],
              completed: 5,
              total: 5,
              complete: true,
            },
            counts: { sites: 2, subscriptions: 1, downloads: 3, mediaFiles: 12, todaySearches: 4 },
            pending: { failedJobs: 1, candidates: 2, alerts: 0, pendingTransfers: 0, manualDownloads: 0 },
          },
        },
      }),
    )
    await page.reload()
    await expect(page.getByText('配置已完成（5 / 5）')).toBeVisible()
    await expect(page.getByText('1 个后台任务执行失败')).toBeVisible()
    await page.unroute('**/api/v1/dashboard/summary')

    // A1: 服务器状态卡片必须展示真实主机内存与运行时长（非占位「—」）
    const runtimeCard = page.locator('.mt-card', { hasText: '服务器状态' })
    await expect(runtimeCard).toBeVisible()
    const memoryBox = runtimeCard.locator('.rounded-xl', { hasText: '已用内存' })
    const uptimeBox = runtimeCard.locator('.rounded-xl', { hasText: '连续运行' })
    await expect(memoryBox).toContainText(/\d+(\.\d+)?\s*(MiB|GiB|TiB|MB|GB|TB)/)
    await expect(uptimeBox).toContainText(/\d+\s*(天|小时|分钟)/)

    // S1-11: STRM 播放入口卡片直达「设置 › 通用与访问」
    await page.locator('.mt-card', { hasText: 'STRM 播放入口' }).getByRole('button', { name: /前往管理/ }).click()
    await expect(page).toHaveURL(/\/settings\?tab=general/)
  })

  test('2. 连接页增改测删、默认启用（S1-12）、错误 reason 与可展开诊断（S1-02）', async ({ page }) => {
    await ensureLoggedIn(page)
    await page.goto('/connections?tab=downloader')
    await expect(page.getByRole('heading', { level: 1, name: '连接' })).toBeVisible()

    // 新建 qBittorrent（默认启用）
    await page.getByRole('button', { name: '添加下载器' }).first().click()
    await expect(page.getByRole('switch', { name: '启用该连接' })).toHaveAttribute('aria-checked', 'true')
    await page.getByLabel('连接名称').fill('E2E 下载节点')
    await page.getByLabel('Web API 地址').fill(process.env.E2E_DOWNLOADER_ENDPOINT || 'http://127.0.0.1:18086')
    await page.getByLabel('用户名').fill('owned-fixture-user')
    await page.getByLabel('密码').fill('owned-fixture-password')
    await page.getByLabel('下载器保存目录').fill('/downloads')
    await page.getByLabel('本程序对应目录').fill(process.env.E2E_FILE_ROOT || '/tmp')
    await page.getByRole('button', { name: '保存连接' }).click()
    await expect(page.getByText('E2E 下载节点')).toBeVisible()

    // 拦截测试连接返回结构化 refused reason + 原始英文报错 -> 主文案仅显示中文原因与建议，原始英文仅在诊断信息（S1-02 / A2）
    await page.route('**/api/v1/integrations/*/test', (route) =>
      route.fulfill({
        json: {
          data: {
            passed: false,
            state: 'unavailable',
            reason: 'refused',
            message: 'dial tcp 192.168.1.10:19798: connect: connection refused',
          },
        },
      }),
    )
    await page.getByRole('button', { name: '测试连接' }).first().click()
    const alertBox = page.getByRole('alert').first()
    await expect(alertBox).toContainText('目标端口拒绝连接')
    await expect(alertBox).not.toContainText('dial tcp')
    await expect(alertBox).not.toContainText('connection refused')
    await page.getByRole('button', { name: '诊断信息' }).click()
    await expect(alertBox).toContainText('原因分类：refused')
    await expect(alertBox).toContainText('dial tcp 192.168.1.10:19798')
    await page.unroute('**/api/v1/integrations/*/test')

    // 删除连接走 ConfirmDialog
    await page.getByRole('button', { name: '删除' }).first().click()
    await expect(page.getByText('确认删除连接？')).toBeVisible()
    await page.getByRole('button', { name: '确认删除' }).click()
    await expect(page.getByText('E2E 下载节点')).toHaveCount(0)
  })

  test('3. 115 官方扫码状态流转与自动刷新（S1-13）', async ({ page }) => {
    await ensureLoggedIn(page)

    let pollCount = 0
    await page.route('**/api/v1/integrations', (route) => {
      if (route.request().method() === 'GET') {
        return route.fulfill({
          json: {
            data: [
              {
                id: 'int-115-e2e',
                kind: 'open115',
                name: '115 主账号',
                enabled: true,
                settings: { appId: '100001' },
                secretFields: [],
                revision: 1,
                lastCheckState: '',
                lastCheckMessage: '',
              },
            ],
          },
        })
      }
      return route.continue()
    })
    await page.route('**/api/v1/integrations/int-115-e2e/115/auth/start', (route) =>
      route.fulfill({
        json: {
          data: {
            sessionId: 'qr-e2e-1',
            state: 'waiting',
            qrCodeImage: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTAwIj48cmVjdCB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgZmlsbD0iIzAwMCIvPjwvc3ZnPg==',
            expiresAt: '2026-12-02T12:00:00Z',
          },
        },
      }),
    )
    await page.route('**/api/v1/integrations/int-115-e2e/115/auth/poll', (route) => {
      pollCount++
      const state = pollCount === 1 ? 'scanned' : 'authorized'
      return route.fulfill({
        json: { data: { sessionId: 'qr-e2e-1', state, expiresAt: '2026-12-02T12:00:00Z' } },
      })
    })

    await page.goto('/connections?tab=storage')
    await page.getByRole('button', { name: '扫码授权' }).click()
    await expect(page.getByAltText('115 官方扫码授权二维码')).toBeVisible()
    await expect(page.getByRole('button', { name: '完成并关闭' })).toBeVisible({ timeout: 8000 })
    await page.getByRole('button', { name: '完成并关闭' }).click()
  })

  test('4. 网络代理结构化保存（I17 迁移）、连通性测试（S1-31）与 375px 零横向溢出', async ({ page }) => {
    await ensureLoggedIn(page)

    const writes: unknown[] = []
    let stored = {
      protocol: 'http',
      host: 'proxy.fixture',
      port: 7890,
      username: 'fixture-user',
      configured: true,
      hasPassword: true,
      needsInput: false,
      tmdb: true,
      sites: false,
      revision: 2,
    }
    await page.route('**/api/v1/settings/network-proxy', (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON()
        writes.push(body)
        stored = {
          ...stored,
          protocol: body.protocol,
          host: body.host,
          port: body.port,
          username: body.username,
          tmdb: body.tmdb,
          sites: body.sites,
          hasPassword: body.clearPassword ? false : Boolean(body.password) || stored.hasPassword,
          revision: stored.revision + 1,
        }
      }
      return route.fulfill({ json: { data: stored } })
    })
    await page.route('**/api/v1/settings/network-proxy/test', (route) =>
      route.fulfill({
        json: { data: { passed: true, latencyMs: 18, message: '代理端口连通正常' } },
      }),
    )

    await page.goto('/connections?tab=aux')
    const panel = page.getByRole('region', { name: '网络代理' })
    await expect(panel.getByLabel('代理密码', { exact: true })).toHaveValue('')

    // 测试代理连通性（S1-31）
    await panel.getByRole('button', { name: '测试代理连通性' }).click()
    await expect(panel.getByText('代理端口连通正常')).toBeVisible()

    // I17 契约：修改主机后需重填或勾选清除密码方可保存
    await panel.getByLabel('代理主机').fill('new.proxy.fixture')
    await expect(panel.getByRole('button', { name: '保存代理设置' })).toBeDisabled()
    await panel.getByText('清除已保存的代理密码', { exact: true }).click()
    await expect(panel.getByRole('button', { name: '保存代理设置' })).toBeEnabled()
    await panel.getByRole('button', { name: '保存代理设置' }).click()
    await expect.poll(() => writes.length).toBe(1)

    // 375px 手机端零横向溢出
    await page.setViewportSize({ width: 375, height: 812 })
    for (const url of ['/dashboard', '/connections?tab=storage', '/connections?tab=aux']) {
      await page.goto(url)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow, url).toBeLessThanOrEqual(1)
    }
  })
})
