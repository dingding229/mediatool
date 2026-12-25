import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { ensureLoggedIn } from './helpers/typed-route'

function execTestSql(sql: string): string {
  const dbUrl = process.env.DATABASE_URL || process.env.TEST_DATABASE_URL || ''
  if (!dbUrl || !dbUrl.includes('media_tool_test')) {
    throw new Error(`Refusing to run E2E SQL without media_tool_test DSN`)
  }
  try {
    return execFileSync('psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-tAc', sql], {
      encoding: 'utf8',
    }).trim()
  } catch (err) {
    const msg = err instanceof Error ? err.message.replace(/postgres:\/\/[^\s]+/g, 'postgres://<redacted>') : String(err)
    throw new Error(`execTestSql failed: ${msg}`)
  }
}

test.describe('S23 真实使用可用性与功能补齐端到端验证（零 API Mock）', () => {
  test('1. S23-01：失效 PT 账号状态旁直出「更新 Cookie」、明文回读保存、操作列粘性可见', async ({ page }) => {
    await ensureLoggedIn(page)

    // 先加载至少一个内置模板，并通过真后端创建测试 PT 账号
    const tplRes = await page.evaluate(async () => {
      const r = await fetch('/api/v1/pt/templates')
      return r.json()
    })
    const firstTplId = (tplRes?.data?.templates?.[0]?.id as string | undefined) || 'hdsky'
    await page.evaluate(async (id) => {
      await fetch('/api/v1/pt/templates/load', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'media-tool' },
        body: JSON.stringify({ ids: [id] }),
      })
    }, firstTplId)

    const initialCookie = 'c_secure_uid=23001; c_secure_pass=initial_s23_cookie'
    const updatedCookie = 'c_secure_uid=23002; c_secure_pass=updated_s23_cookie'
    const createRes = await page.evaluate(
      async ({ siteId, cookie }) => {
        const r = await fetch('/api/v1/integrations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'media-tool' },
          body: JSON.stringify({
            kind: 'ptsite',
            name: 'S23-失效测试站',
            enabled: false,
            settings: { definitionId: siteId },
            secrets: { cookie },
          }),
        })
        return { status: r.status, body: await r.json() }
      },
      { siteId: firstTplId, cookie: initialCookie },
    )
    expect(createRes.status).toBe(201)
    const accId = createRes.body?.data?.id as string
    expect(accId).toBeTruthy()

    try {
      // 将该账号置为启用且登录失效态，并预置接近生产量级的长数值指标（TB 级上传下载、百万魔力、千项做种）
      execTestSql(`
        UPDATE integrations
        SET enabled = true,
            last_check_state = 'unavailable',
            last_check_message = '站点登录已失效，请更新 Cookie 后重试',
            last_checked_at = now()
        WHERE id = '${accId}';
        INSERT INTO site_metrics(account_id, metrics, collected_at, attempted_at, state, message)
        VALUES (
          '${accId}',
          '{"username":"prod_user","level":"Extreme User","uploaded":135735000000000,"downloaded":18240000000000,"ratio":7.44,"bonus":1234567.8,"seeding":1024,"seedingBytes":50137700000000}'::jsonb,
          now() - interval '2 hours',
          now(),
          'failed',
          '站点登录已失效，请更新 Cookie 后重试'
        )
        ON CONFLICT (account_id) DO UPDATE SET metrics = EXCLUDED.metrics, state = EXCLUDED.state, message = EXCLUDED.message;
      `)

      for (const vp of [
        { width: 1280, height: 800 },
        { width: 1440, height: 900 },
      ]) {
        await page.setViewportSize(vp)
        await page.goto('/sites?tab=accounts')
        await expect(page.getByText('S23-失效测试站').first()).toBeVisible()
        const updateBtn = page.getByRole('button', { name: '更新 S23-失效测试站 Cookie' })
        await expect(updateBtn).toBeVisible()
        const editBtnCheck = page.getByRole('button', { name: '编辑 S23-失效测试站' })
        await expect(editBtnCheck).toBeVisible()
        const editBox = await editBtnCheck.boundingBox()
        const cookieBox = await updateBtn.boundingBox()
        expect(editBox).not.toBeNull()
        expect(cookieBox).not.toBeNull()
        expect((editBox?.x ?? 0) + (editBox?.width ?? 0)).toBeLessThanOrEqual(vp.width)
        expect((cookieBox?.x ?? 0) + (cookieBox?.width ?? 0)).toBeLessThanOrEqual(vp.width)
      }

      const updateCookieBtn = page.getByRole('button', { name: '更新 S23-失效测试站 Cookie' })

      // 点击「更新 Cookie」→ 弹窗打开且 Cookie 明文回读并自动聚焦
      await updateCookieBtn.click()
      const cookieInput = page.locator('#site-credential-session')
      await expect(cookieInput).toBeVisible()
      await expect(cookieInput).toHaveJSProperty('tagName', 'TEXTAREA')
      await expect(cookieInput).toHaveValue(initialCookie)

      // 填写新 Cookie，停用以避免测试环境联网探活，保存并回读验证
      await cookieInput.fill(updatedCookie)
      await page.getByRole('switch', { name: '启用站点账号' }).click()
      const saveRespPromise = page.waitForResponse(
        (res) => res.url().includes(`/api/v1/integrations/${accId}`) && res.request().method() === 'PUT',
      )
      await page.getByRole('button', { name: '保存账号' }).click()
      const saveResp = await saveRespPromise
      expect(saveResp.status()).toBe(200)

      // 重新打开编辑弹窗验证新 Cookie 已持久化回读
      await page.getByRole('button', { name: '编辑 S23-失效测试站' }).click()
      await expect(page.locator('#site-credential-session')).toHaveValue(updatedCookie)
      await page.getByRole('button', { name: '取消' }).click()
    } finally {
      execTestSql(`DELETE FROM integrations WHERE id = '${accId}';`)
    }
  })

  test('2. S23-03/04/05：播放器准入手动添加/删除 UA 规则、设置可信反代保存回读、订阅完整表单字段可见', async ({
    page,
  }) => {
    await ensureLoggedIn(page)

    // S23-03: 播放器准入手动添加与删除 UA 规则
    await page.goto('/playback?tab=players')
    await expect(page.getByTestId('saved-ua-rules-card')).toBeVisible()
    await page.getByLabel('UA 规则名称').fill('S23测试播放器')
    await page.getByLabel('UA 匹配内容').fill('S23Player/1.0')
    const saveRulePromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/player-access/policy') && res.request().method() === 'PUT',
    )
    await page.getByRole('button', { name: '添加 UA 规则' }).click()
    expect((await saveRulePromise).status()).toBe(200)
    await expect(page.getByText('S23Player/1.0')).toBeVisible()

    // 清理刚添加的测试 UA 规则
    const deleteRuleRow = page.getByTestId('saved-ua-rules-card').locator('div', { hasText: 'S23Player/1.0' }).last()
    const delBtn = deleteRuleRow.locator('button').last()
    if (await delBtn.count()) {
      const delRulePromise = page.waitForResponse(
        (res) => res.url().includes('/api/v1/player-access/policy') && res.request().method() === 'PUT',
      )
      await delBtn.click()
      expect((await delRulePromise).status()).toBe(200)
    }

    // S23-04: 设置 → 通用与访问：可信反向代理 IP / CIDR 保存并回读
    await page.goto('/settings?tab=general')
    const proxyTextarea = page.getByLabel('可信反向代理 IP 或 CIDR')
    await expect(proxyTextarea).toBeVisible()
    const originalVal = await proxyTextarea.inputValue()
    try {
      await proxyTextarea.fill('127.0.0.1/32')
      const saveProxyPromise = page.waitForResponse(
        (res) => res.url().includes('/api/v1/settings/application') && res.request().method() === 'PUT',
      )
      await page.getByRole('button', { name: '保存可信反代' }).click()
      expect((await saveProxyPromise).status()).toBe(200)
      await page.reload()
      await expect(page.getByLabel('可信反向代理 IP 或 CIDR')).toHaveValue('127.0.0.1/32')
    } finally {
      await proxyTextarea.fill(originalVal)
      await page.getByRole('button', { name: '保存可信反代' }).click().catch(() => {})
    }

    // S23-05: 订阅弹窗完整字段可见（发现方式、来源、编码、拒绝 H&R）
    await page.goto('/subscriptions')
    await page.getByRole('button', { name: '新建订阅' }).first().click()
    await expect(page.getByLabel('发现方式')).toBeVisible()
    await expect(page.getByLabel('资源来源偏好')).toBeVisible()
    await expect(page.getByLabel('视频编码偏好')).toBeVisible()
    await expect(page.getByText('自动拒绝 H&R 种子')).toBeVisible()
  })
})
