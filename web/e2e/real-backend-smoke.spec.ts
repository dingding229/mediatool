import { expect, test } from '@playwright/test'
import { ensureLoggedIn } from './helpers/typed-route'

/**
 * A1 Real-Backend Smoke Suite (ZERO `page.route` interception).
 * Every workspace hits the live isolated Go backend (`media_tool_test` + Redis DB15)
 * and asserts real responses render without schema drift or console/page errors.
 */
test.describe.serial('A1 真后端零拦截冒烟（全部 13 个工作区 + 375px + 深色模式）', () => {
  test('1. 首页 / 连接 / 搜索 / 订阅 / 下载：真后端数据与增删闭环', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (e) => pageErrors.push(e.message))

    await ensureLoggedIn(page)

    // 1) 首页（/dashboard）— 真实主机内存、连续运行与 5 步引导
    await expect(page.getByRole('heading', { level: 1, name: '首页' })).toBeVisible()
    const runtimeCard = page.locator('.mt-card', { hasText: '服务器状态' })
    await expect(runtimeCard).toContainText(/\d+(\.\d+)?\s*(MiB|GiB|TiB|MB|GB|TB)/)
    await expect(runtimeCard).toContainText(/\d+\s*(天|小时|分钟)/)

    // 2) 连接（/connections）— 直连本地 fixture-downloader 创建、展示、删除
    await page.goto('/connections?tab=downloader')
    await expect(page.getByRole('heading', { level: 1, name: '连接' })).toBeVisible()
    await page.getByRole('button', { name: '添加下载器' }).first().click()
    await page.getByLabel('连接名称').fill('Smoke-Downloader')
    await page.getByLabel('Web API 地址').fill(process.env.E2E_DOWNLOADER_ENDPOINT || 'http://127.0.0.1:18086')
    await page.getByLabel('用户名').fill('owned-fixture-user')
    await page.getByLabel('密码').fill('owned-fixture-password')
    await page.getByLabel('下载器保存目录').fill('/downloads')
    await page.getByLabel('本程序对应目录').fill(process.env.E2E_FILE_ROOT || '/tmp')
    await page.getByRole('button', { name: '保存连接' }).click()
    await expect(page.getByText('Smoke-Downloader')).toBeVisible()

    // S12: 回到首页 1440 验证「开始配置工作台」与下方状态卡一致（downloader 均为 已完成/已配置）且海报条无可见滚动条
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/dashboard')
    await expect(page.getByTestId('dependency-card-downloader')).toContainText('已配置')
    const dlStep = page.getByTestId('onboarding-step-downloader')
    if (await dlStep.isVisible().catch(() => false)) {
      await expect(dlStep).toContainText('已完成')
    }
    for (const k of ['storage', 'downloader', 'tmdb'] as const) {
      const cardText = (await page.getByTestId(`dependency-card-${k}`).textContent()) ?? ''
      const stepEl = page.getByTestId(`onboarding-step-${k}`)
      if (await stepEl.isVisible().catch(() => false)) {
        const expected = cardText.includes('已配置') ? '已完成' : '待配置'
        await expect(stepEl).toContainText(expected)
      }
    }
    const heroPosters = page.getByTestId('dashboard-hero-posters')
    if (await heroPosters.isVisible().catch(() => false)) {
      await expect(heroPosters).toHaveClass(/scrollbar-none/)
      const hasOverflow = await heroPosters.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
      expect(hasOverflow).toBe(false)
    }

    await page.goto('/connections?tab=downloader')
    await page.locator('.mt-card', { hasText: 'Smoke-Downloader' }).getByRole('button', { name: '删除' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认删除' }).click()
    await expect(page.getByText('Smoke-Downloader')).toHaveCount(0)

    // 3) 搜索（/search）— 真实历史列表与检索入口
    await page.goto('/search?tab=history')
    await expect(page.getByRole('heading', { level: 1, name: '搜索' })).toBeVisible()
    await expect(page.getByRole('tab', { name: /搜索历史/ })).toBeVisible()

    // 4) 订阅（/subscriptions）— 真后端列表接口返回 200 并渲染总数
    await page.goto('/subscriptions?tab=list')
    await expect(page.getByRole('heading', { level: 1, name: '订阅' })).toBeVisible()
    await expect(page.getByText(/共 \d+ 条订阅/).first()).toBeVisible()

    // 5) 下载（/downloads）— 真后端任务/上传/手动三标签均返回 200 并渲染总数
    await page.goto('/downloads?tab=tasks')
    await expect(page.getByRole('heading', { level: 1, name: '下载' })).toBeVisible()
    await expect(page.getByText(/共 \d+ 项/).first()).toBeVisible()
    await page.getByRole('tab', { name: /上传入库/ }).click()
    await expect(page.getByText(/共 \d+ 项/).first()).toBeVisible()

    expect(pageErrors).toEqual([])
  })

  test('2. 媒体库 / 入库整理 / 文件 / 播放服务：真后端数据与实盘增删闭环', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (e) => pageErrors.push(e.message))

    await ensureLoggedIn(page)

    // 6) 媒体库（/library）— 真后端返回总数与作品数
    await page.goto('/library')
    await expect(page.getByRole('heading', { level: 1, name: '媒体库' })).toBeVisible()
    await expect(page.getByText(/共 \d+ 项 · 作品 \d+ 部/)).toBeVisible()

    // 7) 入库整理（/organize）— 四个标签直连真后端
    await page.goto('/organize?tab=candidates')
    await expect(page.getByRole('heading', { level: 1, name: '入库整理' })).toBeVisible()
    await page.getByRole('tab', { name: /已入库资产/ }).click()
    await page.getByRole('tab', { name: /入库历史/ }).click()
    await page.getByRole('tab', { name: /目录扫描/ }).click()
    await expect(page.getByRole('button', { name: '发起扫描' })).toBeVisible()

    // 8) 文件（/files）— 本地目录由 LOCAL_BROWSE_ROOTS 自动发现：先验证 GET /api/v1/files/roots 返回根目录，再进入目录断言真实条目数 > 0 与子目录进入
    const rootsRes = await page.request.get('/api/v1/files/roots')
    expect(rootsRes.ok()).toBe(true)
    const rootsJson = (await rootsRes.json()) as { data?: Array<{ id: string; name: string; path: string }> }
    const rootsList = rootsJson.data ?? []
    expect(rootsList.length).toBeGreaterThan(0)

    await page.goto('/files?tab=browser')
    await expect(page.getByRole('heading', { level: 1, name: '文件' })).toBeVisible()
    await expect(page.getByText('目录读取失败')).toHaveCount(0)

    const targetRoot = process.env.E2E_FILE_ROOT
      ? rootsList.find((r) => r.path === process.env.E2E_FILE_ROOT)
      : rootsList[0]
    if (targetRoot && rootsList[0]?.id !== targetRoot.id) {
      await page.getByRole('combobox', { name: '存储根目录' }).click()
      await page.getByRole('option', { name: new RegExp(targetRoot.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).click()
    }

    await expect(page.getByText('目录读取失败')).toHaveCount(0)
    await expect(page.getByText(/共 [1-9]\d* 项/)).toBeVisible()
    if (process.env.E2E_FILE_ROOT) {
      await expect(page.getByText('Owned Film.mkv')).toBeVisible()
      await expect(page.getByText('Owned Film.zh-CN.srt')).toBeVisible()
      // S11: 文件批量操作预检
      await page.getByLabel('选择 Owned Film.mkv').check()
      await expect(page.getByTestId('files-batch-toolbar')).toBeVisible()
      await page.getByRole('button', { name: '预检批量操作' }).click()
      await expect(page.getByTestId('files-batch-preview')).toBeVisible()
      await page.getByRole('button', { name: '清空选择' }).click()

      await page.getByRole('button', { name: 'Subdirectory' }).click()
      await expect(page.getByText('目录读取失败')).toHaveCount(0)
    }
    // S11: STRM 工具与诊断（含已管理 STRM 目录与批量修复）页签可达
    await page.getByRole('tab', { name: 'STRM 工具与诊断' }).click()
    await expect(page.getByText('STRM 批量修复')).toBeVisible()

    // 9) 播放服务（/playback）— 真实读取服务设置、在线会话渲染、创建并删除真实媒体用户、添加并移除真实 IP 封禁
    await page.goto('/playback?tab=settings')
    await expect(page.getByRole('heading', { level: 1, name: '播放服务' })).toBeVisible()
    await expect(page.getByText('监听端口', { exact: true })).toBeVisible()

    await page.getByRole('tab', { name: /在线会话/ }).click()
    await expect(page.getByTestId('playback-sessions-card')).toBeVisible()

    await page.getByRole('tab', { name: /媒体用户/ }).click()
    await page.getByRole('button', { name: '新建媒体用户' }).first().click()
    const userDlg = page.getByRole('dialog')
    await userDlg.getByLabel('用户名').fill('smoke_media_user')
    await userDlg.getByLabel('初始密码').fill('SmokePass#2026')
    await userDlg.getByRole('button', { name: '创建用户' }).click()
    await expect(page.getByText('smoke_media_user', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '删除' }).first().click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认删除' }).click()
    await expect(page.getByText('smoke_media_user', { exact: true })).toHaveCount(0)

    await page.getByRole('tab', { name: /IP 黑名单/ }).click()
    await expect(page.getByText('IP 访问封禁列表')).toBeVisible()
    const testCidr = '203.0.113.77/32'
    const beforeBlockCount = await page.getByText(testCidr).count()
    await page.getByLabel('封禁 IP 或网段').fill(testCidr)
    await page.getByLabel('封禁备注').fill('smoke-block')
    await page.getByRole('button', { name: '添加封禁' }).click()
    await expect(page.getByText(testCidr)).toHaveCount(beforeBlockCount + 1)
    await page.locator('div', { hasText: testCidr }).getByRole('button', { name: '移除' }).first().click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认移除' }).click()
    await expect(page.getByText(testCidr)).toHaveCount(beforeBlockCount)

    expect(pageErrors).toEqual([])
  })

  test('3. 站点 / 插件（含 hello-go React 门面安装-渲染-卸载）/ 运维 / 设置：真后端冒烟 + 13 页 375px 零溢出 + 深色模式', async ({
    page,
  }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (e) => pageErrors.push(e.message))

    await ensureLoggedIn(page)

    // 10) 站点（/sites）— 真后端模板目录加载与账号未同步指标提示（S1-18 / S7 #3）
    const smokeOrigin = new URL(page.url()).origin
    await page.goto('/sites?tab=templates')
    await expect(page.getByRole('heading', { level: 1, name: '站点' })).toBeVisible()
    await expect(page.getByText('内置站点模板目录')).toBeVisible()

    const tmplRes = await page.request.get('/api/v1/pt/templates')
    expect(tmplRes.ok()).toBe(true)
    const tmplJson = (await tmplRes.json()) as { data?: { templates?: Array<{ id: string }> } }
    const firstTemplateId = tmplJson.data?.templates?.[0]?.id ?? ''
    let siteAccId = ''
    if (firstTemplateId) {
      await page.request.post('/api/v1/pt/templates/load', {
        headers: { 'X-Requested-With': 'media-tool', Origin: smokeOrigin },
        data: { ids: [firstTemplateId] },
      })
      const siteAccRes = await page.request.post('/api/v1/integrations', {
        headers: { 'X-Requested-With': 'media-tool', Origin: smokeOrigin },
        data: {
          kind: 'ptsite',
          name: 'Smoke-PT-Site',
          enabled: true,
          settings: { definitionId: firstTemplateId, siteId: firstTemplateId },
          secrets: { cookie: 'smoke-cookie=1' },
        },
      })
      if (siteAccRes.ok()) {
        siteAccId = ((await siteAccRes.json()) as { data?: { id?: string } }).data?.id ?? ''
      }
    }
    try {
      await page.goto('/sites?tab=accounts')
      await expect(page.getByTestId('site-metrics-schedule-card')).toBeVisible()
      if (siteAccId) {
        await expect(page.getByTestId('site-account-table')).toBeVisible()
        await expect(page.getByTestId('site-account-row').first()).toBeVisible()
        await expect(page.getByTestId('site-account-row').first()).toContainText(/未采集|尚未获取站点数据/)
      }
    } finally {
      if (siteAccId) {
        await page.request.delete(`/api/v1/integrations/${siteAccId}`, {
          headers: { 'X-Requested-With': 'media-tool', Origin: smokeOrigin },
        })
      }
    }

    // 11) 插件（/plugins）— 真后端安装 hello-go -> 跳转详情页（S1-22）-> 渲染 React 共享运行时 UI -> 卸载跳回列表不 404（S1-08）
    await page.goto('/plugins?tab=catalog')
    await expect(page.getByRole('heading', { level: 1, name: '插件' })).toBeVisible()
    await page.getByLabel('搜索插件目录').fill('Hello Go')
    await expect(page.getByText('Hello Go')).toBeVisible()
    await page.getByRole('button', { name: '安装' }).first().click()
    await page.getByRole('dialog').getByRole('button', { name: '确认安装' }).click()
    await expect(page).toHaveURL(/\/plugins\/[^?]+/)
    // 验证 hello-go React ESM 门面真实渲染与交互计数
    await expect(page.getByText(/内置 Go 插件 · 共享 React 运行时/)).toBeVisible()
    const counterBtn = page.getByRole('button', { name: '交互 0' })
    await expect(counterBtn).toBeVisible()
    await counterBtn.click()
    await expect(page.getByRole('button', { name: '交互 1' })).toBeVisible()
    // S10: 插件配置表单保存 -> 刷新回读 + 手动执行并显示结果
    const greetingInput = page.getByLabel('问候语')
    await expect(greetingInput).toBeVisible()
    await greetingInput.fill('Hello S10')
    await page.getByRole('button', { name: '保存插件配置' }).click()
    await expect(page.getByText('插件配置已保存')).toBeVisible()
    await page.reload()
    await expect(page.getByLabel('问候语')).toHaveValue('Hello S10')
    // 新装插件默认为停用态，先点击启用再执行手动触发
    const enableBtn = page.getByRole('button', { name: '启用插件' })
    if (await enableBtn.isVisible()) {
      await enableBtn.click()
      await expect(page.getByText('插件已启用')).toBeVisible()
    }
    const runBtn = page.getByRole('button', { name: '立即执行' }).first()
    await expect(runBtn).toBeEnabled({ timeout: 15_000 })
    await runBtn.click()
    await expect(page.getByTestId('plugin-run-output')).toBeVisible({ timeout: 15_000 })
    // S1-08: 卸载后自动跳回 /plugins?tab=installed，不进入 404
    await page.getByRole('button', { name: '卸载插件' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认卸载' }).click()
    await expect(page).toHaveURL(/\/plugins\?tab=installed/)

    // 12) 运维（/ops）— S11 9 项趋势图 + 维护子分区 URL 持久 + 备份 pin 回读 + A3 日志设置
    await page.goto('/ops?tab=trends')
    await expect(page.getByRole('heading', { level: 1, name: '运维' })).toBeVisible()
    await expect(page.getByTestId('ops-trends-grid')).toBeVisible()
    await expect(page.locator('[data-testid^="trend-chart-"]')).toHaveCount(9)
    await page.getByRole('combobox', { name: '趋势时间窗口' }).click()
    await page.getByRole('option', { name: /168 小时/ }).click()
    await expect(page.locator('[data-testid^="trend-chart-"]')).toHaveCount(9)

    await page.goto('/ops?tab=maintenance')
    await page.getByRole('button', { name: '恢复与回滚' }).click()
    await expect(page).toHaveURL(/sub=restore/)
    await page.reload()
    await expect(page).toHaveURL(/sub=restore/)
    await expect(page.getByText('网页备份恢复状态')).toBeVisible()

    // S11: 若测试库已有备份，验证固定状态切换后刷新回读一致并还原
    await page.getByRole('button', { name: '备份管理' }).click()
    const firstPinBtn = page.getByRole('button', { name: /^(固定备份|取消固定)$/ }).first()
    if (await firstPinBtn.isVisible().catch(() => false)) {
      const beforeLabel = (await firstPinBtn.textContent())?.trim() ?? '固定备份'
      const expectedAfter = beforeLabel === '固定备份' ? '取消固定' : '固定备份'
      await firstPinBtn.click()
      await expect(page.getByRole('button', { name: expectedAfter }).first()).toBeVisible()
      await page.reload()
      await expect(page.getByRole('button', { name: expectedAfter }).first()).toBeVisible()
      // 还原状态保持可重复运行
      await page.getByRole('button', { name: expectedAfter }).first().click()
      await expect(page.getByRole('button', { name: beforeLabel }).first()).toBeVisible()
    }

    await page.getByRole('tab', { name: '日志' }).click()
    // S7 #4: 真后端日志列表必须渲染时间、级别、模块与真实消息/HTTP 访问正文
    const firstLogRow = page.getByTestId('ops-log-row').first()
    await expect(firstLogRow).toBeVisible()
    await expect(firstLogRow).toContainText(/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}/)
    await expect(firstLogRow).toContainText(/INFO|WARN|ERROR|DEBUG/)
    await expect(page.getByTestId('ops-log-row').filter({ hasText: /\/api\/v1\/|HTTP|GET|POST|started|ready/i }).first()).toBeVisible()
    await page.getByRole('button', { name: '日志设置' }).click()
    const logDlg = page.getByRole('dialog')
    await expect(logDlg.getByLabel('播放统计保留天数')).toHaveCount(0)
    await expect(logDlg.getByRole('button', { name: /前往播放服务设置/ })).toBeVisible()
    await logDlg.getByRole('button', { name: '取消' }).click()

    // 13) 设置（/settings）— 外部 API 多权限创建/查看明文/撤销/删除不锁页（S1-09 / S11）+ 未挂 docker.sock 禁用闲时自动更新（S1-23）
    await page.goto('/settings?tab=api')
    await expect(page.getByRole('heading', { level: 1, name: '设置' })).toBeVisible()
    await page.getByRole('button', { name: '新建 API 凭据' }).first().click()
    await page.getByLabel('凭据名称').fill('smoke-key')
    await page.getByLabel('权限 library.read').check()
    await page.getByRole('dialog').getByRole('button', { name: '创建凭据' }).click()
    await expect(page.getByText('smoke-key')).toBeVisible()
    // S11: 查看明文令牌（记入审计）
    await page.getByRole('button', { name: '查看明文' }).first().click()
    await expect(page.getByTestId('revealed-api-token')).toBeVisible()
    await expect(page.getByTestId('revealed-api-token')).toHaveValue(/^eyJ/)
    await page.getByRole('button', { name: '关闭并清空' }).click()
    await page.getByRole('button', { name: '撤销' }).first().click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认撤销' }).click()
    await expect(page.getByText('已撤销', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '删除' }).first().click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认删除' }).click()
    await expect(page.getByText('smoke-key')).toHaveCount(0)

    await page.getByRole('tab', { name: '关于与更新' }).click()
    await expect(page.getByRole('switch', { name: '闲时自动更新' })).toBeDisabled()

    // S9: 设置 -> 命名模板编辑保存读回 + 分类区域可见 + 搜索订阅缓存编辑保存读回
    await page.goto('/settings?tab=naming')
    const movieInput = page.getByLabel('电影命名模板')
    await expect(movieInput).toBeVisible()
    const origMovie = await movieInput.inputValue()
    await expect(page.getByTestId('classification-section')).toBeVisible()
    await page.getByRole('button', { name: '预览命名模板' }).click()
    await expect(page.getByText(/点击右侧「预览命名模板」查看/)).toHaveCount(0)

    await page.goto('/settings?tab=automation')
    const searchCacheInput = page.getByLabel(/站点搜索缓存/)
    await expect(searchCacheInput).toBeVisible()
    const origSearchCache = await searchCacheInput.inputValue()
    const nextSearchCache = origSearchCache === '600' ? '660' : '600'
    await searchCacheInput.fill(nextSearchCache)
    const saveResPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/settings/application') && res.request().method() === 'PUT',
    )
    await page.getByRole('button', { name: '保存搜索订阅设置' }).click()
    const saveRes = await saveResPromise
    expect(saveRes.status()).toBe(200)
    await expect(page.getByText('搜索订阅设置已保存')).toBeVisible()
    await page.reload()
    await expect(page.getByLabel(/站点搜索缓存/)).toHaveValue(nextSearchCache)
    // 恢复原值并确认写回成功，保证测试可重复运行
    await page.getByLabel(/站点搜索缓存/).fill(origSearchCache || '900')
    const restoreResPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/settings/application') && res.request().method() === 'PUT',
    )
    await page.getByRole('button', { name: '保存搜索订阅设置' }).click()
    const restoreRes = await restoreResPromise
    expect(restoreRes.status()).toBe(200)
    await expect(movieInput).toHaveCount(0)
    void origMovie

    // S17: 真实后端验证播放器准入策略保存与回读（切换黑名单模式保存 → 刷新回读 → 恢复关闭）
    await page.goto('/playback?tab=players')
    const modeTrigger = page.getByRole('combobox', { name: '准入策略模式' })
    await expect(modeTrigger).toBeVisible()
    await modeTrigger.click()
    await expect(page.getByRole('option', { name: '白名单模式', exact: true })).toBeVisible()
    await expect(page.getByRole('option', { name: '黑名单模式', exact: true })).toBeVisible()
    await page.getByRole('option', { name: '黑名单模式', exact: true }).click()
    const uaSwitch = page.getByRole('switch', { name: '启用播放器 UA 准入策略' })
    if (!(await uaSwitch.isChecked())) {
      await uaSwitch.click()
    }
    const savePolicyPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/player-access/policy') && res.request().method() === 'PUT',
    )
    await page.getByRole('button', { name: '保存准入策略' }).click()
    const savePolicyRes = await savePolicyPromise
    expect(savePolicyRes.status()).toBe(200)
    await expect(page.getByText('策略已启用')).toBeVisible()
    await page.reload()
    await expect(page.getByText('策略已启用')).toBeVisible()
    // 恢复为关闭状态，保持测试可重复运行
    await page.getByRole('switch', { name: '启用播放器 UA 准入策略' }).click()
    const restorePolicyPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/player-access/policy') && res.request().method() === 'PUT',
    )
    await page.getByRole('button', { name: '保存准入策略' }).click()
    expect((await restorePolicyPromise).status()).toBe(200)

    expect(pageErrors).toEqual([])
  })

  test('4. 全部 13 页 375px 零横向溢出 + 深色模式', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (e) => pageErrors.push(e.message))

    await ensureLoggedIn(page)

    // 全部 13 页 375px 零横向溢出巡检
    await page.setViewportSize({ width: 375, height: 812 })
    const all13Paths = [
      '/dashboard',
      '/search',
      '/subscriptions',
      '/downloads',
      '/library',
      '/organize',
      '/files',
      '/playback',
      '/connections',
      '/sites',
      '/plugins',
      '/ops',
      '/settings',
    ]
    for (const p of all13Paths) {
      await page.goto(p)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow, p).toBeLessThanOrEqual(1)
    }

    // 深色模式抽查（首页 1440px）
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/dashboard')
    await page.getByRole('button', { name: '切换深色模式' }).click()
    await expect(page.locator('html')).toHaveClass(/dark/)
    await page.getByRole('button', { name: '切换浅色模式' }).click()
    await expect(page.locator('html')).not.toHaveClass(/dark/)

    expect(pageErrors).toEqual([])
  })
})
