import { expect, test } from '@playwright/test'
import { ensureLoggedIn } from './helpers/typed-route'

test.describe('S24 旧版功能全面补齐真后端端到端验证（零 API Mock）', () => {
  test('1. 首页 5 项快捷卡 + 站点模板分区/分页 + 播放服务访问明细/缓存GC + 设置自动检查/闲时诊断/PWA + 插件 DAG 编辑器 + 文件诊断 + 运维隐藏例行成功', async ({
    page,
  }) => {
    await ensureLoggedIn(page)

    // 首页：5 项业务规模快捷统计卡与 1/5/15m 负载
    await page.goto('/dashboard')
    await expect(page.getByTestId('dashboard-quick-stats')).toBeVisible()
    await expect(page.getByText('系统负载 (1/5/15m)')).toBeVisible()

    // 站点模板：分为已加载/可加载两区
    await page.goto('/sites?tab=templates')
    await expect(page.getByText(/可加载模板/)).toBeVisible()

    // 播放服务：访问明细切换 + 预处理清理截图缓存按钮
    await page.goto('/playback?tab=players')
    const eventsRespPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/player-access/events') && res.request().method() === 'GET',
    )
    await page.getByRole('button', { name: '访问明细' }).click()
    expect((await eventsRespPromise).status()).toBe(200)

    await page.goto('/playback?tab=processing')
    await expect(page.getByRole('button', { name: '清理截图缓存' })).toBeVisible()

    // 设置：自动检查更新保存 + 闲时更新条件诊断 + 移动端 PWA 状态
    await page.goto('/settings?tab=about')
    const saveCheckPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/system/updates/settings') && res.request().method() === 'PUT',
    )
    await page.getByRole('button', { name: '保存检查设置' }).click()
    expect((await saveCheckPromise).status()).toBe(200)

    await page.goto('/settings?tab=mobile')
    await expect(page.getByText(/移动端与 PWA 安装/)).toBeVisible()

    // 下载：手动添加支持上传 .torrent
    await page.goto('/downloads?tab=manual')
    await expect(page.getByText('上传 .torrent')).toBeVisible()

    // 文件：单文件 302 链路诊断卡片 + 修复资产 ID 指定框
    await page.goto('/files?tab=tools')
    await expect(page.getByTestId('strm-diagnose-card')).toBeVisible()
    await expect(page.getByLabel('指定修复资产 ID')).toBeVisible()

    // 运维：隐藏例行成功任务开关
    await page.goto('/ops?tab=jobs')
    await expect(page.getByText('隐藏例行成功任务')).toBeVisible()

    // 插件：工作流 JSON DAG 编辑器完整操作区
    await page.goto('/plugins?tab=workflows')
    await expect(page.getByLabel('工作流定义 JSON')).toBeVisible()
    await expect(page.getByRole('button', { name: '保存工作流' })).toBeVisible()
  })
})
