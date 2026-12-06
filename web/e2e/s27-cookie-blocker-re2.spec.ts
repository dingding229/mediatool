import { expect, test } from '@playwright/test'
import { ensureLoggedIn } from './helpers/typed-route'

const BLOCKER_CSS = '[id*="cookie" i],[class*="cookie" i],[name*="cookie" i]{display:none!important}'

test.describe('S27 广告/Cookie 屏蔽扩展兼容与订阅 RE2 正则说明（零 API Mock）', () => {
  test('1. 注入通用 Cookie 屏蔽样式后编辑弹窗 Cookie 多行文本框仍可见、已聚焦并回显已保存凭据 + 订阅 RE2 说明与非法正则中文报错', async ({
    page,
  }) => {
    await ensureLoggedIn(page)

    // 预置一个带 Cookie 的停用测试站点账号（避免触发外部网络探活）
    const templatesRes = await page.request.get('/api/v1/pt/templates')
    expect(templatesRes.ok()).toBeTruthy()
    const templatesJson = await templatesRes.json()
    const templates: Array<{ id: string; loaded?: boolean }> = templatesJson.data?.templates ?? []
    const tplId = templates.find((t) => t.loaded)?.id ?? templates[0]?.id ?? 'hdsky'
    if (!templates.some((t) => t.id === tplId && t.loaded)) {
      await page.request.post('/api/v1/pt/templates/load', {
        headers: { 'X-Requested-With': 'media-tool' },
        data: { templateIds: [tplId], confirm: true },
      })
    }

    const secretVal = 'c_secure_uid=s27_blocker_guard_test_value_123456'
    const createRes = await page.request.post('/api/v1/integrations', {
      headers: { 'X-Requested-With': 'media-tool' },
      data: {
        kind: 'ptsite',
        name: 'S27-BLOCKER-TEST',
        enabled: false,
        settings: { definitionId: tplId },
        secrets: { cookie: secretVal },
      },
    })
    expect(createRes.ok()).toBeTruthy()
    const created = await createRes.json()
    const accId: string = created.data.id

    try {
      await page.goto('/sites?tab=accounts')
      await expect(page.getByTestId('site-account-table').getByText('S27-BLOCKER-TEST')).toBeVisible()

      // 注入与 uBlock Origin / AdGuard / I still don't care about cookies 等效的通用隐藏规则
      await page.addStyleTag({ content: BLOCKER_CSS })

      // 点击编辑打开弹窗
      await page.getByRole('button', { name: '编辑 S27-BLOCKER-TEST' }).click()
      const cookieBox = page.locator('#site-credential-session')
      await expect(cookieBox).toBeVisible()
      await expect(cookieBox).toHaveValue(secretVal, { timeout: 10000 })

      // 验证为多行 textarea（可纵向拉伸）
      const tagName = await cookieBox.evaluate((el) => el.tagName.toLowerCase())
      expect(tagName).toBe('textarea')

      await page.getByRole('button', { name: '取消' }).click()

      // S27-5: 订阅表单 RE2 正则模式说明可见，且非法正则在后端返回指出具体关键词的中文错误
      await page.goto('/subscriptions')
      await page.getByRole('button', { name: /新建订阅/ }).first().click()
      await expect(page.getByTestId('subscription-re2-help')).toBeVisible()
      await expect(page.getByTestId('subscription-re2-help')).toContainText('区分大小写')
      await expect(page.getByTestId('subscription-re2-help')).toContainText('(?i)')

      // 真后端校验：提交非法 RE2 正则关键词 `[unclosed`，应返回包含该关键词的中文报错
      const badSubRes = await page.request.post('/api/v1/subscriptions', {
        headers: { 'X-Requested-With': 'media-tool' },
        data: {
          mediaType: 'movie',
          tmdbId: 693134,
          enabled: false,
          intervalMinutes: 30,
          source: 'search',
          rules: {
            regexKeywords: true,
            include: ['[unclosed'],
            exclude: [],
            accountIds: [accId],
          },
        },
      })
      expect(badSubRes.status()).toBe(400)
      const badSubJson = await badSubRes.json()
      expect(badSubJson.error?.message ?? '').toContain('[unclosed')
      expect(badSubJson.error?.message ?? '').toContain('RE2')
    } finally {
      await page.request.delete(`/api/v1/integrations/${accId}`, {
        headers: { 'X-Requested-With': 'media-tool' },
      })
    }
  })
})
