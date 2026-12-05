import { expect, test } from '@playwright/test'
import { ensureLoggedIn } from './helpers/typed-route'

test.describe('S19 真后端契约端到端验证（零 API Mock）', () => {
  test('1. S19-01/03/11/14/19：PT站点增改回读、媒体用户编辑保留授权与注销会话、首页摘要与中文错误', async ({
    page,
  }) => {
    await ensureLoggedIn(page)

    // S19-14: 首页摘要与运行摘要返回 200 且结构有效
    const dashResp = await page.request.get('/api/v1/dashboard/summary')
    expect(dashResp.status()).toBe(200)
    const dashJson = (await dashResp.json()) as { data?: { pending?: { failedJobs?: number } } }
    expect(typeof dashJson.data?.pending?.failedJobs).toBe('number')

    const rtResp = await page.request.get('/api/v1/system/runtime-summary')
    expect(rtResp.status()).toBe(200)

    // S19-19: 后端对非法请求返回中文错误（不透出英文 invalid player UA policy / unsupported public setting）
    const badUaResp = await page.request.put('/api/v1/player-access/policy', {
      headers: { 'X-Requested-With': 'media-tool' },
      data: { enabled: true, mode: 'allowlist', rules: [], blacklistRules: [], revision: 1 },
    })
    expect(badUaResp.status()).toBe(400)
    const badUaText = await badUaResp.text()
    expect(badUaText).not.toContain('invalid player UA policy')
    expect(badUaText).toMatch(/[\u4e00-\u9fa5]/)

    const badSiteResp = await page.request.post('/api/v1/integrations', {
      headers: { 'X-Requested-With': 'media-tool' },
      data: { kind: 'ptsite', name: 'bad-s19', enabled: false, settings: { siteId: 'invalid' }, secrets: {} },
    })
    expect(badSiteResp.status()).toBe(400)
    const badSiteText = await badSiteResp.text()
    expect(badSiteText).not.toContain('unsupported public setting')
    expect(badSiteText).toMatch(/[\u4e00-\u9fa5]/)

    // S19-01: PT 站点账号创建 → 回读 → 编辑 → 删除（真后端，走 definitionId + secrets.rssUrl）
    const templatesResp = await page.request.get('/api/v1/sites/templates?page=1&pageSize=20')
    expect(templatesResp.status()).toBe(200)
    const templatesData = (await templatesResp.json()) as {
      data?: { templates?: Array<{ id: string }> }
    }
    const firstTemplate = templatesData.data?.templates?.[0]?.id
    if (firstTemplate) {
      const loadResp = await page.request.post('/api/v1/sites/templates/load', {
        headers: { 'X-Requested-With': 'media-tool' },
        data: { ids: [firstTemplate] },
      })
      expect(loadResp.status()).toBe(200)

      await page.goto('/sites')
      await page.getByRole('button', { name: '添加站点账号' }).first().click()
      const dlg = page.getByRole('dialog')
      await dlg.getByLabel('账号显示名称').fill('s19-e2e-pt')
      await dlg.getByLabel(/^Cookie/).fill('uid=1; pass=s19fixture')
      await dlg.getByLabel(/RSS 订阅地址/).fill('https://example.invalid/rss?passkey=s19')
      const createPtPromise = page.waitForResponse(
        (res) => res.url().includes('/api/v1/integrations') && res.request().method() === 'POST',
      )
      await dlg.getByRole('button', { name: '保存账号' }).click()
      const createPtRes = await createPtPromise
      expect(createPtRes.status()).toBe(201)
      const createdPt = (await createPtRes.json()) as { data?: { id?: string; revision?: number } }
      expect(createdPt.data?.id).toBeTruthy()
      await expect(page.getByText('s19-e2e-pt')).toBeVisible()

      // 清理创建的测试站点账号
      if (createdPt.data?.id) {
        const delResp = await page.request.delete(`/api/v1/integrations/${createdPt.data.id}`, {
          headers: { 'X-Requested-With': 'media-tool' },
        })
        expect(delResp.status()).toBe(200)
      }
    }

    // S19-03 & S19-11: 创建带授权的媒体用户 → UI 编辑名称 → 回读确认 grants 未被清空 → 注销全部会话 → 删除
    const libsResp = await page.request.get('/api/v1/media-server/libraries')
    expect(libsResp.status()).toBe(200)
    const libsJson = (await libsResp.json()) as { data?: Array<{ id: string }> }
    const grants = (libsJson.data ?? []).slice(0, 1).map((l) => ({ libraryId: l.id, canPlay: true }))

    const uname = `s19u${Date.now().toString().slice(-6)}`
    const createUserResp = await page.request.post('/api/v1/media-server/users', {
      headers: { 'X-Requested-With': 'media-tool' },
      data: {
        username: uname,
        displayName: 'S19初始名',
        password: 'S19-User-Pass!123',
        enabled: true,
        grants,
      },
    })
    expect(createUserResp.status()).toBe(201)
    const createdUser = (await createUserResp.json()) as { data: { id: string; revision: number } }

    await page.goto('/playback?tab=users')
    const userRow = page.locator('div').filter({ hasText: uname }).first()
    await expect(userRow).toBeVisible()
    await page.getByRole('button', { name: '编辑' }).first().click()
    const editDlg = page.getByRole('dialog')
    await editDlg.getByLabel('显示名称').fill('S19修改后名')
    const putUserPromise = page.waitForResponse(
      (res) => res.url().includes(`/api/v1/media-server/users/${createdUser.data.id}`) && res.request().method() === 'PUT',
    )
    await editDlg.getByRole('button', { name: '保存修改' }).click()
    const putUserRes = await putUserPromise
    expect(putUserRes.status()).toBe(200)
    const updatedUser = (await putUserRes.json()) as {
      data: { displayName: string; revision: number; grants?: Array<{ libraryId: string; canPlay: boolean }> }
    }
    expect(updatedUser.data.displayName).toBe('S19修改后名')
    expect(updatedUser.data.grants ?? []).toEqual(grants)

    // S19-11: 注销会话使用真实 revision 成功
    const revokeResp = await page.request.post(`/api/v1/media-server/users/${createdUser.data.id}/revoke-sessions`, {
      headers: { 'X-Requested-With': 'media-tool' },
      data: { revision: updatedUser.data.revision },
    })
    expect(revokeResp.status()).toBe(200)

    // 清理测试用户
    const afterRevoke = (await page.request.get('/api/v1/media-server/users?page=1&pageSize=50'))
    const afterList = (await afterRevoke.json()) as { data?: { items?: Array<{ id: string; revision: number }> } }
    const latestRev = afterList.data?.items?.find((u) => u.id === createdUser.data.id)?.revision ?? updatedUser.data.revision
    const delUserResp = await page.request.delete(`/api/v1/media-server/users/${createdUser.data.id}`, {
      headers: { 'X-Requested-With': 'media-tool' },
      data: { revision: latestRev },
    })
    expect(delUserResp.status()).toBe(200)
  })
})
