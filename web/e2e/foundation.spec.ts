import { expect, test } from '@playwright/test'

const ADMIN_USER = process.env.E2E_ADMIN_USERNAME || 'e2e_admin'
const ADMIN_PASS = process.env.E2E_ADMIN_PASSWORD || 'e2e_password_1234'
const INIT_TOKEN = process.env.E2E_ADMIN_INITIALIZATION_TOKEN || ''

test.describe.serial('S4 Batch 1 React Foundation E2E', () => {
  test('1. 初次初始化注册、退出与深链回跳登录（S1-30）', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))

    await page.goto('/login')
    const setupRes = await page.request.get('/api/v1/auth/setup')
    const setupBody = await setupRes.json()

    if (setupBody?.data?.registrationOpen) {
      await expect(page.getByText('创建唯一管理员账号')).toBeVisible()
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
    await expect(page.getByRole('heading', { level: 1, name: '首页' })).toBeVisible()

    // 退出登录
    await page.getByRole('button', { name: '退出' }).click()
    await expect(page).toHaveURL(/\/login/)

    // 改密成功提示横幅（S1-30）
    await page.goto('/login?passwordChanged=1')
    await expect(page.getByText('密码已修改成功，请使用新密码重新登录。')).toBeVisible()

    // 未登录访问深链 -> 跳登录并带 redirect -> 登录后回跳
    await page.goto('/sites?tab=templates')
    await expect(page).toHaveURL(/\/login\?redirect=/)
    await page.getByLabel('用户名').fill(ADMIN_USER)
    await page.getByLabel('密码').fill(ADMIN_PASS)
    await page.getByRole('button', { name: '登录工作台' }).click()
    await expect(page).toHaveURL(/\/sites\?tab=templates/)
    expect(errors).toEqual([])
  })

  test('2. 侧栏 13 项导航、⌘K 搜索标签、主题持久化与通知中心分离（S1-27/34）', async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('用户名').fill(ADMIN_USER)
    await page.getByLabel('密码').fill(ADMIN_PASS)
    await page.getByRole('button', { name: '登录工作台' }).click()
    await expect(page).toHaveURL(/\/dashboard/)

    // 侧栏逐项导航
    const navItems = ['搜索', '订阅', '下载', '媒体库', '入库整理', '文件', '播放服务', '连接', '站点', '插件', '运维', '设置', '首页']
    for (const label of navItems) {
      await page.locator('aside').getByRole('button', { name: label, exact: true }).click()
      await expect(page.getByRole('heading', { level: 1, name: label })).toBeVisible()
    }

    // ⌘K 搜索页内子标签并跳转（S1-34）
    await page.getByRole('button', { name: '快速前往' }).click()
    await page.getByPlaceholder(/输入页面名称/).fill('播放器准入')
    await page.getByText('播放服务 › 播放器准入').click()
    await expect(page).toHaveURL(/\/playback\?tab=players/)

    // 通知中心铃铛只展示待处理与告警（不跳版本更新，S1-27）
    await page.getByRole('button', { name: '系统通知与待处理' }).click()
    await expect(page.getByText('通知与待处理')).toBeVisible()
    await expect(page.getByText('失败的后台任务')).toBeVisible()
    await page.keyboard.press('Escape')

    // 主题切换并刷新持久化
    await page.getByRole('button', { name: '切换深色模式' }).click()
    await expect(page.locator('html')).toHaveClass(/dark/)
    await page.reload()
    await expect(page.locator('html')).toHaveClass(/dark/)
    await page.getByRole('button', { name: '切换浅色模式' }).click()
    await expect(page.locator('html')).not.toHaveClass(/dark/)
  })

  test('3. 旧 URL 重定向抽样、PWA sw.js 与 chunk 自动恢复', async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('用户名').fill(ADMIN_USER)
    await page.getByLabel('密码').fill(ADMIN_PASS)
    await page.getByRole('button', { name: '登录工作台' }).click()
    await expect(page).toHaveURL(/\/dashboard/)

    await page.goto('/mediaLibrary')
    await expect(page).toHaveURL(/\/library/)

    await page.goto('/strm')
    await expect(page).toHaveURL(/\/files\?tab=strm/)

    await page.goto('/trends')
    await expect(page).toHaveURL(/\/ops\?tab=trends/)

    await page.goto('/ops?tab=attention')
    await expect(page).toHaveURL(/\/ops\?tab=health/)

    // 验证 PWA sw.js 已替换 __BUILD_ID__
    const swRes = await page.request.get('/sw.js')
    expect(swRes.ok()).toBe(true)
    const swText = await swRes.text()
    expect(swText).not.toContain('__BUILD_ID__')

    // 验证 chunk 加载失败时自动写入 sessionStorage 冷却标记（防循环刷新）
    const hasRecoveryMarker = await page.evaluate(() => {
      window.sessionStorage.removeItem('media-tool:chunk-recovery:v1')
      const ev = new Event('vite:preloadError', { cancelable: true }) as Event & { payload?: Error }
      ev.payload = new Error('Failed to fetch dynamically imported module: /assets/stale.js')
      // Override reload via history/marker check
      window.dispatchEvent(ev)
      return window.sessionStorage.getItem('media-tool:chunk-recovery:v1')
    })
    expect(hasRecoveryMarker).toBeTruthy()
  })

  test('4. 手机端 375px 抽屉导航与零横向溢出', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/login')
    await page.getByLabel('用户名').fill(ADMIN_USER)
    await page.getByLabel('密码').fill(ADMIN_PASS)
    await page.getByRole('button', { name: '登录工作台' }).click()
    await expect(page).toHaveURL(/\/dashboard/)

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)

    await page.getByRole('button', { name: '打开导航' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '站点', exact: true }).click()
    await expect(page).toHaveURL(/\/sites\?tab=accounts/)
  })
})
