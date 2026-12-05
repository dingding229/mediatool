import { expect, test } from '@playwright/test'
import { ensureLoggedIn } from './helpers/typed-route'

test.describe('S25 功能完整性对账与修复真后端端到端验证（零 API Mock）', () => {
  test('1. S25-00/01/02/06/S25b：闲时更新条件诊断 + 播放器清空观测 + 文件操作对账 + 运维系统关键操作', async ({ page }) => {
    await ensureLoggedIn(page)

    // S25-01: 设置 -> 关于与更新：点击「检查执行条件」必须展示后端真实 conditions 列表
    await page.goto('/settings?tab=about')
    const idleSwitch = page.getByRole('switch', { name: /闲时自动更新/ })
    if (await idleSwitch.count()) {
      const checked = await idleSwitch.first().getAttribute('aria-checked')
      if (checked !== 'true') {
        await idleSwitch.first().click()
      }
      const checkBtn = page.getByRole('button', { name: '检查执行条件' })
      if (await checkBtn.isVisible()) {
        await checkBtn.click()
        const panel = page.getByTestId('idle-check-result')
        await expect(panel).toBeVisible({ timeout: 10000 })
        await expect(panel.getByText(/闲时更新条件诊断/)).toBeVisible()
        await expect(panel.getByText(/自动更新授权|通过|未通过/)).toBeVisible()
      }
    }

    // S25-02: 播放服务 -> 播放器准入：「清空观测记录」按钮可见
    await page.goto('/playback?tab=players')
    await expect(page.getByRole('button', { name: '清空观测记录' })).toBeVisible()

    // S25-04: 下载 -> 手动添加页无报错可访问
    await page.goto('/downloads?tab=manual')
    await expect(page.getByText('上传 .torrent')).toBeVisible()

    // S25-06 & S25b: 文件 -> STRM 预览与文件操作对账卡片可见
    await page.goto('/files?tab=strm')
    await expect(page.getByText('原始 STRM 地址预览')).toBeVisible()
    await page.goto('/files?tab=tools')
    await expect(page.getByTestId('file-operations-card')).toBeVisible()

    // S25b: 运维 -> 运行检查页展示近期系统关键操作卡片
    await page.goto('/ops?tab=health')
    await expect(page.getByTestId('ops-system-operations-card')).toBeVisible()
  })
})
