import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { ensureLoggedIn } from './helpers/typed-route'

function execTestSql(sql: string): string {
  const dbUrl = process.env.DATABASE_URL || process.env.TEST_DATABASE_URL || ''
  if (!dbUrl || !dbUrl.includes('media_tool_test')) {
    throw new Error(`Refusing to execute E2E fixture SQL without media_tool_test DSN (got: ${dbUrl ? 'non-test' : 'empty'})`)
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

  test('2. S19-06/07/08/09/12：插件权限扩大确认、运维重试真实revision、下载重试reconcile、删除外挂字幕、入库确认剧集集数', async ({
    page,
  }) => {
    await ensureLoggedIn(page)

    // --- S19-06: 插件权限扩大确认（kind=review + scopes）→ 回读 approvedScopes ---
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
    expect(helloDef?.fingerprint).toBeTruthy()
    const expectedScopes = (helloDef?.manifest?.permissions ?? [])
      .map((p) => p.scope)
      .filter((s): s is string => Boolean(s))
      .sort()
    const installRes = await page.request.post('/api/v1/plugins/operations', {
      headers: { 'X-Requested-With': 'media-tool' },
      data: {
        kind: 'install',
        pluginId: 'hello-go',
        fingerprint: helloDef!.fingerprint,
        scopes: expectedScopes,
        config: {},
        confirm: true,
        operationKey: `s19-06-install-${Date.now()}`,
      },
    })
    expect([200, 201, 202]).toContain(installRes.status())
    const installed = (await installRes.json()) as { data?: { id?: string; revision?: number } }
    const instId = installed.data?.id
    expect(instId).toBeTruthy()

    // 在 media_tool_test 模拟插件定义权限扩大（approved_fingerprint 落后 + reason=permission_review_required）
    execTestSql(`
      UPDATE plugin_v2_instances
      SET approved_fingerprint = '${'0'.repeat(64)}',
          runtime_state = 'needs_action',
          desired_state = 'disabled',
          reason = 'permission_review_required'
      WHERE id = '${instId}';
      DELETE FROM plugin_v2_grants WHERE instance_id = '${instId}';
    `)

    await page.goto('/plugins?tab=installed')
    await page.getByRole('button', { name: '审查并确认权限' }).first().click()
    const reviewDlg = page.getByRole('dialog')
    await expect(reviewDlg).toBeVisible()
    const reviewReqPromise = page.waitForRequest(
      (req) => req.url().includes('/api/v1/plugins/operations') && req.method() === 'POST',
    )
    const reviewResPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/plugins/operations') && res.request().method() === 'POST',
    )
    await reviewDlg.getByRole('button', { name: '确认新权限并启用' }).click()
    const reviewReq = await reviewReqPromise
    const reviewBody = reviewReq.postDataJSON() as { kind?: string; scopes?: string[]; fingerprint?: string }
    expect(reviewBody.kind).toBe('review')
    expect([...(reviewBody.scopes ?? [])].sort()).toEqual(expectedScopes)
    expect(reviewBody.fingerprint).toBe(helloDef!.fingerprint)
    const reviewRes = await reviewResPromise
    expect([200, 202]).toContain(reviewRes.status())
    const reviewedJson = (await reviewRes.json()) as { data?: { revision?: number } }

    // 回读 review 计划确认 approvedScopes 已更新且 added 清空
    const afterReview = await page.request.get(`/api/v1/plugins/${instId}/review`)
    expect(afterReview.status()).toBe(200)
    const afterReviewJson = (await afterReview.json()) as {
      data?: { approvedScopes?: string[]; added?: string[] }
    }
    expect([...(afterReviewJson.data?.approvedScopes ?? [])].sort()).toEqual(expectedScopes)
    expect(afterReviewJson.data?.added ?? []).toEqual([])

    // 清理卸载测试插件实例
    const removeRes = await page.request.post('/api/v1/plugins/operations', {
      headers: { 'X-Requested-With': 'media-tool' },
      data: {
        kind: 'remove',
        instanceId: instId,
        expectedRevision: reviewedJson.data?.revision ?? (installed.data?.revision ?? 1) + 1,
        fingerprint: helloDef!.fingerprint,
        confirm: true,
        operationKey: `s19-06-remove-${Date.now()}`,
      },
    })
    expect([200, 202]).toContain(removeRes.status())

    // --- S19-07: 运维页重试失败任务（非 1 真实 revision）→ 回读状态已排队 ---
    const jobId = randomUUID()
    execTestSql(`
      INSERT INTO jobs(id, kind, queue, state, control_revision, payload, last_error, created_at, updated_at)
      VALUES ('${jobId}', 'system.check', 'default', 'failed', 3, '{"source":"s19-e2e"}'::jsonb, 's19 fixture failure', now(), now());
    `)
    try {
      await page.goto('/ops?tab=jobs')
      const jobRow = page
        .locator('div.flex')
        .filter({ hasText: 's19 fixture failure' })
        .filter({ has: page.getByRole('button', { name: '重试' }) })
        .first()
      await expect(jobRow).toBeVisible()
      const ctrlReqPromise = page.waitForRequest(
        (req) => req.url().includes(`/api/v1/tasks/jobs/${jobId}/retry`) && req.method() === 'POST',
      )
      const ctrlResPromise = page.waitForResponse(
        (res) => res.url().includes(`/api/v1/tasks/jobs/${jobId}/retry`) && res.request().method() === 'POST',
      )
      await jobRow.getByRole('button', { name: '重试' }).click()
      const ctrlReq = await ctrlReqPromise
      const ctrlBody = ctrlReq.postDataJSON() as { confirm?: boolean; revision?: number }
      expect(ctrlBody.confirm).toBe(true)
      expect(ctrlBody.revision).toBe(3)
      const ctrlRes = await ctrlResPromise
      expect([200, 202]).toContain(ctrlRes.status())

      const jobStatusRes = await page.request.get(`/api/v1/tasks/jobs/${jobId}`)
      expect(jobStatusRes.status()).toBe(200)
      const jobStatus = (await jobStatusRes.json()) as {
        data?: { state?: string; revision?: number; queued?: boolean }
      }
      expect(jobStatus.data?.revision).toBeGreaterThanOrEqual(4)
      expect(jobStatus.data?.state).not.toBe('failed')
    } finally {
      execTestSql(`DELETE FROM jobs WHERE id = '${jobId}';`)
    }

    // --- S19-08: 下载页传输重试发送 action=reconcile + allowRestartIfAbsent=true ---
    const trCloudId = randomUUID()
    const trResId = randomUUID()
    const trDlId = randomUUID()
    const trDlFileId = randomUUID()
    const trId = randomUUID()
    const trJobId = randomUUID()
    execTestSql(`
      INSERT INTO integrations(id, kind, name, enabled, settings, credentials_ciphertext, last_check_state)
      VALUES ('${trCloudId}', 'clouddrive2', 's19-e2e-cd2', false, '{"endpoint":"http://127.0.0.1:1","cloudRoot":"/115/S19"}'::jsonb, decode('00', 'hex'), 'ready');
      INSERT INTO resources(id, account_id, torrent_id, title, download_hint_ciphertext)
      VALUES ('${trResId}', '${trCloudId}', 's19e2e08', 'S19 Transfer E2E', decode('00', 'hex'));
      INSERT INTO download_tasks(id, resource_id, integration_id, download_state, details)
      VALUES ('${trDlId}', '${trResId}', '${trCloudId}', 'local_complete', '{}'::jsonb);
      INSERT INTO download_files(id, task_id, file_index, relative_path, size_bytes, local_path, media_state)
      VALUES ('${trDlFileId}', '${trDlId}', 0, 'S19E2E.mkv', 1024, '/tmp/S19E2E.mkv', 'pending');
      INSERT INTO transfer_tasks(id, download_file_id, integration_id, destination, device_id, state)
      VALUES ('${trId}', '${trDlFileId}', '${trCloudId}', '/115/S19/e2e-retry.mkv', 's19dev', 'pending');
      INSERT INTO jobs(id, kind, queue, state, payload, idempotency_key)
      VALUES ('${trJobId}', 'transfer.upload', 'transfer', 'failed', jsonb_build_object('transferId', '${trId}'), 'transfer:${trId}');
    `)
    try {
      await page.goto('/downloads?tab=uploads')
      const trRow = page
        .locator('div')
        .filter({ hasText: '/115/S19/e2e-retry.mkv' })
        .filter({ has: page.getByRole('button', { name: '重试' }) })
        .first()
      await expect(trRow).toBeVisible()
      await trRow.getByRole('button', { name: '重试' }).click()
      const trReqPromise = page.waitForRequest(
        (req) => req.url().includes(`/api/v1/transfers/${trId}/control`) && req.method() === 'POST',
      )
      const trResPromise = page.waitForResponse(
        (res) => res.url().includes(`/api/v1/transfers/${trId}/control`) && res.request().method() === 'POST',
      )
      await page.getByRole('alertdialog').getByRole('button', { name: '确认执行' }).click()
      const trReq = await trReqPromise
      const trBody = trReq.postDataJSON() as { action?: string; allowRestartIfAbsent?: boolean }
      expect(trBody.action).toBe('reconcile')
      expect(trBody.allowRestartIfAbsent).toBe(true)
      const trRes = await trResPromise
      expect(await trRes.text()).not.toContain('unsupported control')
    } finally {
      execTestSql(`
        DELETE FROM jobs WHERE id = '${trJobId}';
        DELETE FROM transfer_tasks WHERE id = '${trId}';
        DELETE FROM download_files WHERE id = '${trDlFileId}';
        DELETE FROM download_tasks WHERE id = '${trDlId}';
        DELETE FROM resources WHERE id = '${trResId}';
        DELETE FROM integrations WHERE id = '${trCloudId}';
      `)
    }

    // --- S19-09: 媒体库上传并删除外挂字幕（携带真实 revision）→ 回读消失 ---
    const subStorageId = randomUUID()
    const subFileId = randomUUID()
    const subAssetId = randomUUID()
    const subMediaId = randomUUID()
    execTestSql(`
      INSERT INTO storage_connections(id, name, provider) VALUES ('${subStorageId}', 's19-sub-store', 'clouddrive2');
      INSERT INTO cloud_files(id, storage_id, full_path, size_bytes) VALUES ('${subFileId}', '${subStorageId}', '/s19/sub-movie.mkv', 2048);
      INSERT INTO media_assets(id, cloud_file_id) VALUES ('${subAssetId}', '${subFileId}');
      INSERT INTO media_items(id, media_type, tmdb_id, title, release_year, metadata) VALUES ('${subMediaId}', 'movie', 990109, 'S19字幕测试影片', '2026', '{}');
      INSERT INTO media_asset_bindings(asset_id, media_id) VALUES ('${subAssetId}', '${subMediaId}');
    `)
    try {
      const uploadRes = await page.request.post(`/api/v1/media/assets/${subAssetId}/subtitles`, {
        headers: { 'X-Requested-With': 'media-tool' },
        multipart: {
          uploadId: `s19-sub-${Date.now()}`,
          language: 'zh-CN',
          file: {
            name: 's19-delete-me.zh.srt',
            mimeType: 'application/x-subrip',
            buffer: Buffer.from('1\n00:00:00,000 --> 00:00:01,000\nS19 subtitle fixture\n', 'utf8'),
          },
        },
      })
      expect([200, 201]).toContain(uploadRes.status())
      const uploadedSub = (await uploadRes.json()) as { data?: { id?: string; revision?: number } }
      expect(uploadedSub.data?.id).toBeTruthy()

      await page.goto('/library')
      await page.getByText('S19字幕测试影片').first().click()
      const subRow = page.getByTestId('subtitle-entry-row').filter({ hasText: 's19-delete-me.zh.srt' }).first()
      await expect(subRow).toBeVisible()
      await subRow.getByRole('button', { name: '删除' }).click()
      const delSubReqPromise = page.waitForRequest(
        (req) =>
          req.url().includes(`/api/v1/media/assets/${subAssetId}/subtitles/${uploadedSub.data!.id}`) &&
          req.method() === 'DELETE',
      )
      const delSubResPromise = page.waitForResponse(
        (res) =>
          res.url().includes(`/api/v1/media/assets/${subAssetId}/subtitles/${uploadedSub.data!.id}`) &&
          res.request().method() === 'DELETE',
      )
      await page.getByRole('alertdialog').getByRole('button', { name: '确认删除字幕' }).click()
      const delSubReq = await delSubReqPromise
      const delSubBody = delSubReq.postDataJSON() as { confirm?: boolean; revision?: number }
      expect(delSubBody.confirm).toBe(true)
      expect(delSubBody.revision).toBe(uploadedSub.data?.revision ?? 1)
      const delSubRes = await delSubResPromise
      expect(delSubRes.status()).toBe(200)

      // 回读确认字幕记录已消失
      const afterSubs = await page.request.get(`/api/v1/media/assets/${subAssetId}/subtitles`)
      expect(afterSubs.status()).toBe(200)
      const afterSubsJson = (await afterSubs.json()) as { data?: { items?: Array<{ id: string }> } }
      expect((afterSubsJson.data?.items ?? []).some((s) => s.id === uploadedSub.data!.id)).toBe(false)
    } finally {
      execTestSql(`
        DELETE FROM managed_subtitles WHERE asset_id = '${subAssetId}';
        DELETE FROM media_asset_bindings WHERE asset_id = '${subAssetId}';
        DELETE FROM media_assets WHERE id = '${subAssetId}';
        DELETE FROM media_items WHERE id = '${subMediaId}';
        DELETE FROM cloud_files WHERE id = '${subFileId}';
        DELETE FROM storage_connections WHERE id = '${subStorageId}';
      `)
    }

    // --- S19-12: 入库整理确认剧集候选发送非空 episodes（1,2）而非硬编码 [] ---
    const orgStorageId = randomUUID()
    const orgFileId = randomUUID()
    const orgCandId = randomUUID()
    const localSamplePath = `${process.env.E2E_FILE_ROOT || '/tmp'}/Owned Film.mkv`
    execTestSql(`
      INSERT INTO storage_connections(id, name, provider) VALUES ('${orgStorageId}', 's19-org-local', 'clouddrive2');
      INSERT INTO cloud_files(id, storage_id, provider_file_id, full_path, size_bytes)
      VALUES ('${orgFileId}', '${orgStorageId}', '${localSamplePath}', '${localSamplePath}', 40);
      INSERT INTO library_candidates(id, file_id) VALUES ('${orgCandId}', '${orgFileId}');
    `)
    try {
      await page.goto('/organize?tab=candidates')
      const candRow = page
        .locator('div')
        .filter({ hasText: 'Owned Film.mkv' })
        .filter({ has: page.getByRole('button', { name: '修正并确认' }) })
        .first()
      await expect(candRow).toBeVisible()
      await candRow.getByRole('button', { name: '修正并确认' }).click()
      const idDlg = page.getByRole('dialog')
      await idDlg.getByRole('combobox', { name: '身份媒体类型' }).click()
      await page.getByRole('option', { name: '剧集' }).click()
      await idDlg.getByLabel('TMDB ID').fill('99')
      await idDlg.getByLabel('季数').fill('1')
      await idDlg.getByLabel('集数（逗号分隔）').fill('1, 2')
      const confirmReqPromise = page.waitForRequest(
        (req) => req.url().includes(`/api/v1/library/candidates/${orgCandId}/confirm`) && req.method() === 'POST',
      )
      const confirmResPromise = page.waitForResponse(
        (res) => res.url().includes(`/api/v1/library/candidates/${orgCandId}/confirm`) && res.request().method() === 'POST',
      )
      await idDlg.getByRole('button', { name: '保存身份' }).click()
      const confirmReq = await confirmReqPromise
      const confirmBody = confirmReq.postDataJSON() as {
        mediaType?: string
        tmdbId?: number
        season?: number
        episodes?: number[]
      }
      expect(confirmBody.mediaType).toBe('series')
      expect(confirmBody.tmdbId).toBe(99)
      expect(confirmBody.season).toBe(1)
      expect(confirmBody.episodes).toEqual([1, 2])
      const confirmRes = await confirmResPromise
      expect(await confirmRes.text()).not.toContain('series confirmation requires a season and episode coverage')
    } finally {
      execTestSql(`
        DELETE FROM library_candidates WHERE id = '${orgCandId}';
        DELETE FROM cloud_files WHERE id = '${orgFileId}';
        DELETE FROM storage_connections WHERE id = '${orgStorageId}';
      `)
    }
  })
})
