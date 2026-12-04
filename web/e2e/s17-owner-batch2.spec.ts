import { expect, test } from '@playwright/test'
import { ensureLoggedIn, fulfillTyped } from './helpers/typed-route'

test.describe('S17 业主第二批反馈端到端验证', () => {
  test('1. 关于与更新：闲时自动更新开关可打开保存并回读 + 最新更新日志展示与折叠', async ({ page }) => {
    await ensureLoggedIn(page)

    let idleState = {
      enabled: false,
      startTime: '02:00',
      endTime: '05:00',
      quietMinutes: 60,
      revision: 1,
      reason: '',
      updaterAvailable: true,
    }
    let lastIdlePutBody: Record<string, unknown> | null = null

    await page.route('**/api/v1/system/online-update', (route) =>
      fulfillTyped(route, '/api/v1/system/online-update', 'get', {
        data: {
          available: true,
          reason: '',
          backupDir: '/data/online-update',
          job: null,
        },
      }),
    )

    await page.route('**/api/v1/system/online-update/idle', async (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON() as Record<string, unknown>
        lastIdlePutBody = body
        idleState = {
          ...idleState,
          enabled: Boolean(body.enabled),
          startTime: String(body.startTime || '02:00'),
          endTime: String(body.endTime || '05:00'),
          quietMinutes: Number(body.quietMinutes || 60),
          revision: idleState.revision + 1,
        }
        return fulfillTyped(route, '/api/v1/system/online-update/idle', 'put', {
          data: idleState,
        })
      }
      return fulfillTyped(route, '/api/v1/system/online-update/idle', 'get', {
        data: idleState,
      })
    })

    await page.route('**/api/v1/system/updates', (route) =>
      fulfillTyped(route, '/api/v1/system/updates', 'get', {
        data: {
          enabled: true,
          intervalHours: 12,
          hasUpdate: false,
          currentAtLeastLatest: true,
          noticeVersion: '',
          current: { version: '0.53.1', commit: '7f2cfb8', buildTime: '2026-12-04T16:00:00Z' },
          result: {
            status: 'verified',
            checkedAt: '2026-12-04T16:10:00Z',
            latest: {
              version: '0.53.1',
              tag: 'v0.53.1',
              commit: '7f2cfb878eeecde483576745161b0c5cfb070b75',
              digest: 'sha256:50a4bca90d112a39bbb16ac8deb5e96ba6c4d5a16a15540ed13e60ae5d54e362',
              minimumSchema: 99,
              schema: 99,
              platform: 'linux/amd64',
              repository: 'dingding229/mediatool',
              publishedAt: '2026-12-04T16:05:00Z',
              url: 'https://github.com/dingding229/mediatool/releases/tag/v0.53.1',
              notes: '## 0.53.1 更新日志\n- **下载清理**：本地源文件缺失时视为已清理\n- **PT 采集**：修复 HTTP/1.1 稳定性',
            },
          },
        },
      }),
    )

    await page.goto('/settings?tab=about')
    await expect(page.getByText('当前已是最新版本')).toBeVisible()

    // 最新更新日志面板展示与折叠
    const notesPanel = page.getByTestId('latest-release-notes-panel')
    await expect(notesPanel).toBeVisible()
    await expect(notesPanel).toContainText('最新更新日志（v0.53.1）')
    await expect(notesPanel).toContainText('本地源文件缺失时视为已清理')
    await notesPanel.getByRole('button', { name: /最新更新日志/ }).click()
    await expect(notesPanel).not.toContainText('本地源文件缺失时视为已清理')
    await notesPanel.getByRole('button', { name: /最新更新日志/ }).click()
    await expect(notesPanel).toContainText('本地源文件缺失时视为已清理')

    // 闲时自动更新开关打开 → 填写窗口与密码 → 保存并回读
    const idleSwitch = page.getByRole('switch', { name: '闲时自动更新' })
    await expect(idleSwitch).toBeEnabled()
    await expect(idleSwitch).not.toBeChecked()
    await idleSwitch.click()

    const form = page.getByTestId('idle-update-window-form')
    await expect(form).toBeVisible()
    await expect(form.getByLabel('闲时开始时间')).toHaveValue('02:00')
    await expect(form.getByLabel('闲时结束时间')).toHaveValue('05:00')
    await expect(form.getByLabel('安静时长（分钟）')).toHaveValue('60')

    await form.getByLabel('闲时开始时间').fill('01:30')
    await form.getByLabel('闲时结束时间').fill('04:30')
    await form.getByLabel('安静时长（分钟）').fill('45')
    await form.getByLabel('闲时更新当前管理员密码').fill('admin-fixture-pass')
    await form.getByLabel('确认闲时自动更新风险').check()
    await form.getByRole('button', { name: '保存闲时更新设置' }).click()

    await expect.poll(() => lastIdlePutBody).toMatchObject({
      enabled: true,
      startTime: '01:30',
      endTime: '04:30',
      quietMinutes: 45,
      confirm: true,
    })
    await expect(page.getByText(/已开启 · 时间段 01:30–04:30 · 安静 45 分钟/)).toBeVisible()
  })

  test('2. 播放服务：准入策略白名单保存回读 + 下拉无冗余说明', async ({ page }) => {
    await ensureLoggedIn(page)

    let policy = {
      enabled: false,
      mode: 'off',
      revision: 2,
      updatedAt: '2026-12-04T16:00:00Z',
      rules: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          label: 'Lavf',
          matchType: 'prefix',
          userAgent: 'Lavf',
          enabled: true,
        },
      ],
      blacklistRules: [],
    }
    let lastPolicyPut: Record<string, unknown> | null = null

    await page.route('**/api/v1/player-access/policy', async (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON() as Record<string, unknown>
        lastPolicyPut = body
        policy = {
          ...policy,
          enabled: Boolean(body.enabled),
          mode: String(body.mode),
          revision: policy.revision + 1,
        }
        return fulfillTyped(route, '/api/v1/player-access/policy', 'put', { data: policy })
      }
      return fulfillTyped(route, '/api/v1/player-access/policy', 'get', { data: policy })
    })

    await page.goto('/playback?tab=players')
    const modeTrigger = page.getByRole('combobox', { name: '准入策略模式' })
    await modeTrigger.click()
    await expect(page.getByRole('option', { name: '白名单模式', exact: true })).toBeVisible()
    await expect(page.getByRole('option', { name: '黑名单模式', exact: true })).toBeVisible()
    await expect(page.getByText('仅放行')).toHaveCount(0)
    await expect(page.getByText('仅拦截')).toHaveCount(0)
    await page.getByRole('option', { name: '白名单模式', exact: true }).click()

    await page.getByRole('switch', { name: '启用播放器 UA 准入策略' }).click()
    await page.getByRole('button', { name: '保存准入策略' }).click()

    await expect.poll(() => lastPolicyPut).toMatchObject({
      enabled: true,
      mode: 'whitelist',
      revision: 2,
    })
    await expect(page.getByText('策略已启用')).toBeVisible()
  })

  test('3. 搜索结果页顶部作品卡显示 TMDB 海报与可展开简介', async ({ page }) => {
    await ensureLoggedIn(page)

    const longOverview =
      '在风云变幻的盛世长安，少女凭借过人胆识与聪慧步步为营，在家族变故与朝堂暗涌之间寻得真相，与志同道合的伙伴携手守望家国安宁与心中所爱，展开一段跌宕起伏的命运传奇故事。'

    await page.route('**/api/v1/search/run-s17-demo*', (route) =>
      fulfillTyped(route, '/api/v1/search/{id}', 'get', {
        data: {
          id: 'run-s17-demo',
          keyword: '嫁金钗',
          state: 'succeeded',
          createdAt: '2026-12-05T00:00:00Z',
          total: 0,
          excluded: 0,
          sites: [],
          resources: [],
          media: {
            id: 300146,
            mediaType: 'series',
            title: '嫁金钗',
            originalTitle: 'Jia Jin Chai',
            year: '2026',
            posterPath: '/s17-poster.jpg',
            overview: longOverview,
          },
        },
      }),
    )

    await page.route('**/api/v1/media/tmdb/image*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"><rect width="100" height="150" fill="#d97706"/></svg>',
      }),
    )

    await page.goto('/search/results/run-s17-demo')
    const card = page.getByTestId('search-work-card')
    await expect(card).toBeVisible()
    await expect(card.getByAltText('嫁金钗 海报')).toBeVisible()
    await expect(card.getByTestId('search-work-overview')).toContainText('在风云变幻的盛世长安')
    await card.getByRole('button', { name: '展开简介' }).click()
    await expect(card.getByRole('button', { name: '收起简介' })).toBeVisible()
  })
})
