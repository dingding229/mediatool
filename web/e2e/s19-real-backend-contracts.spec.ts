import { expect, test } from '@playwright/test'
import { ensureLoggedIn } from './helpers/typed-route'

test.describe('S19 真后端契约端到端验证（零 API Mock）', () => {
  test('1. S19-01/02/03/05/11/14/19：PT站点增改回读、改密契约、媒体用户保留授权与注销会话、插件列表启停、首页摘要与中文错误', async ({
    page,
  }) => {
    await ensureLoggedIn(page)

    // S19-14: 首页摘要与运行摘要返回 200 且结构有效
    const dashResp = await page.request.get('/api/v1/dashboard/summary')
    expect(dashResp.status()).toBe(200)
    const dashJson = (await dashResp.json()) as { data?: { pending?: { failedJobs?: number } } }
    expect(typeof dashJson.data?.pending?.failedJobs).toBe('number')

    const rtResp = await page.request.get('/api/v1/system/runtime')
    expect(rtResp.status()).toBe(200)

    // S19-19: 后端对非法请求返回中文错误（先读取当前 revision，避免 409）
    const policyGet = await page.request.get('/api/v1/player-access/policy')
    expect(policyGet.status()).toBe(200)
    const policyJson = (await policyGet.json()) as { data?: { revision?: number } }
    const policyRev = policyJson.data?.revision ?? 1
    const badUaResp = await page.request.put('/api/v1/player-access/policy', {
      headers: { 'X-Requested-With': 'media-tool' },
      data: { enabled: true, mode: 'allowlist', rules: [], blacklistRules: [], revision: policyRev },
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
    const templatesResp = await page.request.get('/api/v1/pt/templates')
    expect(templatesResp.status()).toBe(200)
    const templatesData = (await templatesResp.json()) as {
      data?: { templates?: Array<{ id: string }> }
    }
    const firstTemplate = templatesData.data?.templates?.[0]?.id
    expect(firstTemplate).toBeTruthy()
    if (firstTemplate) {
      const loadResp = await page.request.post('/api/v1/pt/templates/load', {
        headers: { 'X-Requested-With': 'media-tool' },
        data: { ids: [firstTemplate] },
      })
      expect(loadResp.status()).toBe(200)

      await page.goto('/sites')
      await page.getByRole('button', { name: '添加站点账号' }).first().click()
      const dlg = page.getByRole('dialog')
      await dlg.getByLabel('账号显示名称').fill('s19-e2e-pt')
      // 关闭启用开关，避免 CI 无外网 Cookie 触发远端探活
      const enableSwitch = dlg.getByRole('switch', { name: '启用站点账号' })
      if ((await enableSwitch.getAttribute('aria-checked')) === 'true') {
        await enableSwitch.click()
      }
      await dlg.getByLabel(/^Cookie/).fill('uid=1; pass=s19fixture')
      await dlg.getByLabel(/RSS 订阅地址/).fill('https://example.invalid/rss?passkey=s19')
      const createPtPromise = page.waitForResponse(
        (res) => res.url().includes('/api/v1/integrations') && res.request().method() === 'POST',
      )
      await dlg.getByRole('button', { name: '保存账号' }).click()
      const createPtRes = await createPtPromise
      expect([200, 201]).toContain(createPtRes.status())
      const createdPt = (await createPtRes.json()) as { data?: { id?: string; revision?: number } }
      expect(createdPt.data?.id).toBeTruthy()
      await expect(page.getByTestId('site-account-row').getByText('s19-e2e-pt')).toBeVisible()

      // 清理创建的测试站点账号
      if (createdPt.data?.id) {
        const delResp = await page.request.delete(`/api/v1/integrations/${createdPt.data.id}`, {
          headers: { 'X-Requested-With': 'media-tool' },
        })
        expect(delResp.status()).toBe(200)
      }
    }

    // S19-02: 设置页修改管理员密码提交时必须包含 confirmPassword（使用错误当前密码避免破坏测试会话，验证不报 password_mismatch）
    await page.goto('/settings?tab=security')
    await page.getByLabel('当前密码').fill('wrong-current-pass-s19')
    await page.getByLabel('新密码', { exact: true }).fill('S19-New-Pass!2026')
    await page.getByLabel('确认新密码').fill('S19-New-Pass!2026')
    const pwReqPromise = page.waitForRequest(
      (req) => req.url().includes('/api/v1/auth/password') && req.method() === 'POST',
    )
    const pwResPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/auth/password') && res.request().method() === 'POST',
    )
    await page.getByRole('button', { name: '更新密码并重新登录' }).click()
    const pwReq = await pwReqPromise
    const pwBody = pwReq.postDataJSON() as { confirmPassword?: string }
    expect(pwBody.confirmPassword).toBe('S19-New-Pass!2026')
    const pwRes = await pwResPromise
    const pwResText = await pwRes.text()
    expect(pwResText).not.toContain('password_mismatch')

    // S19-03 & S19-11: 创建带授权的媒体用户 → UI 编辑名称 → 回读确认 grants 未被清空 → UI 注销全部会话 → 删除
    const libsResp = await page.request.get('/api/v1/media-server/native/library-mappings?page=1&pageSize=25')
    expect(libsResp.status()).toBe(200)
    const libsJson = (await libsResp.json()) as { data?: { items?: Array<{ libraryId?: string; id?: string }> } }
    const grants = (libsJson.data?.items ?? [])
      .map((l) => l.libraryId || l.id || '')
      .filter(Boolean)
      .slice(0, 1)
      .map((libraryId) => ({ libraryId, canPlay: true }))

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
    expect([200, 201]).toContain(createUserResp.status())
    const createdUser = (await createUserResp.json()) as { data: { id: string; revision: number } }

    await page.goto('/playback?tab=users')
    const userRow = page
      .locator('div.flex')
      .filter({ hasText: `账号 ${uname}` })
      .filter({ has: page.getByRole('button', { name: '编辑' }) })
      .first()
    await expect(userRow).toBeVisible()
    await userRow.getByRole('button', { name: '编辑' }).click()
    const editDlg = page.getByRole('dialog')
    await editDlg.getByLabel('显示名称').fill('S19修改后名')
    const putUserPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/media-server/users/${createdUser.data.id}`) && res.request().method() === 'PUT',
    )
    await editDlg.getByRole('button', { name: '保存修改' }).click()
    const putUserRes = await putUserPromise
    expect(putUserRes.status()).toBe(200)
    const updatedUser = (await putUserRes.json()) as {
      data: { displayName: string; revision: number; grants?: Array<{ libraryId: string; canPlay: boolean }> }
    }
    expect(updatedUser.data.displayName).toBe('S19修改后名')
    expect(updatedUser.data.grants ?? []).toHaveLength(grants.length)
    expect(updatedUser.data.grants ?? []).toMatchObject(grants)

    // 等待用户列表刷新回读出最新 revision 后再点击注销会话
    await expect(userRow).toContainText('S19修改后名')

    // S19-11: 通过 UI 点击注销会话，校验发送真实 revision 且返回 200
    const revokeReqPromise = page.waitForRequest(
      (req) =>
        req.url().includes(`/api/v1/media-server/users/${createdUser.data.id}/sessions/revoke`) &&
        req.method() === 'POST',
    )
    const revokeResPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/media-server/users/${createdUser.data.id}/sessions/revoke`) &&
        res.request().method() === 'POST',
    )
    await userRow.getByRole('button', { name: '注销会话' }).click()
    const revokeReq = await revokeReqPromise
    const revokeBody = revokeReq.postDataJSON() as { revision?: number }
    expect(revokeBody.revision).toBe(updatedUser.data.revision)
    const revokeRes = await revokeResPromise
    expect(revokeRes.status()).toBe(200)

    // 清理测试用户
    const afterRevoke = await page.request.get('/api/v1/media-server/users?page=1&pageSize=50')
    const afterList = (await afterRevoke.json()) as { data?: { items?: Array<{ id: string; revision: number }> } }
    const latestRev =
      afterList.data?.items?.find((u) => u.id === createdUser.data.id)?.revision ?? updatedUser.data.revision
    const delUserResp = await page.request.delete(`/api/v1/media-server/users/${createdUser.data.id}`, {
      headers: { 'X-Requested-With': 'media-tool' },
      data: { revision: latestRev },
    })
    expect(delUserResp.status()).toBe(200)

    // S19-05: 插件列表开关启停携带真实 fingerprint，真后端返回 200
    const catalogRes = await page.request.get('/api/v1/plugins/catalog')
    expect(catalogRes.status()).toBe(200)
    const catalogJson = (await catalogRes.json()) as {
      data?: {
        items?: Array<{
          fingerprint?: string
          manifest?: { id?: string; permissions?: Array<{ scope?: string }> }
        }>
      }
    }
    const helloDef = catalogJson.data?.items?.find((c) => c.manifest?.id === 'hello-go')
    if (helloDef?.fingerprint) {
      const installRes = await page.request.post('/api/v1/plugins/operations', {
        headers: { 'X-Requested-With': 'media-tool' },
        data: {
          kind: 'install',
          pluginId: 'hello-go',
          fingerprint: helloDef.fingerprint,
          scopes: (helloDef.manifest?.permissions ?? []).map((p) => p.scope).filter(Boolean),
          config: {},
          confirm: true,
          operationKey: `s19-install-${Date.now()}`,
        },
      })
      expect([200, 201]).toContain(installRes.status())
      const installJson = (await installRes.json()) as { data?: { id?: string; revision?: number } }
      const pluginInstanceId = installJson.data?.id
      if (pluginInstanceId) {
        await page.goto('/plugins?tab=installed')
        const toggleSwitch = page.getByRole('switch', { name: /切换.*启停/ }).first()
        await expect(toggleSwitch).toBeVisible()
        const toggleReqPromise = page.waitForRequest(
          (req) => req.url().includes('/api/v1/plugins/operations') && req.method() === 'POST',
        )
        const toggleResPromise = page.waitForResponse(
          (res) => res.url().includes('/api/v1/plugins/operations') && res.request().method() === 'POST',
        )
        await toggleSwitch.click()
        const toggleReq = await toggleReqPromise
        const toggleBody = toggleReq.postDataJSON() as { kind?: string; fingerprint?: string }
        expect(toggleBody.kind).toBe('enable')
        expect(toggleBody.fingerprint).toBe(helloDef.fingerprint)
        const toggleRes = await toggleResPromise
        expect([200, 202]).toContain(toggleRes.status())
        const toggledJson = (await toggleRes.json()) as { data?: { revision?: number } }

        // 清理卸载 hello-go 实例
        const removeRes = await page.request.post('/api/v1/plugins/operations', {
          headers: { 'X-Requested-With': 'media-tool' },
          data: {
            kind: 'remove',
            instanceId: pluginInstanceId,
            expectedRevision: toggledJson.data?.revision ?? (installJson.data?.revision ?? 1) + 1,
            fingerprint: helloDef.fingerprint,
            confirm: true,
            operationKey: `s19-remove-${Date.now()}`,
          },
        })
        expect([200, 202]).toContain(removeRes.status())
      }
    }
  })
})
