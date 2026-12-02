import { expect, test, type Page } from '@playwright/test'

const ADMIN_USER = process.env.E2E_ADMIN_USERNAME || 'e2e_admin'
const ADMIN_PASS = process.env.E2E_ADMIN_PASSWORD || 'e2e_password_1234'
const INIT_TOKEN = process.env.E2E_ADMIN_INITIALIZATION_TOKEN || ''

async function ensureLoggedIn(page: Page) {
  await page.goto('/login')
  const setupRes = await page.request.get('/api/v1/auth/setup')
  const setupBody = await setupRes.json()
  if (setupBody?.data?.registrationOpen) {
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
}

test.describe('S4 Batch 4 Media & Playback E2E (Library / Organize / Files / Playback)', () => {
  test('1. 媒体库海报墙与剧集 → 季 → 单集文件路径 → 返回剧集 + 元数据编辑 + 375px（S1-14）', async ({ page }) => {
    await ensureLoggedIn(page)

    let patchedTitle = ''
    await page.route('**/api/v1/media/library?*', (route) => {
      const url = new URL(route.request().url())
      const parentId = url.searchParams.get('parentId')
      if (!parentId) {
        return route.fulfill({
          json: {
            data: {
              source: 'managed',
              page: 1,
              pageSize: 24,
              total: 2,
              workTotal: 2,
              categories: [{ id: 'cat-1', name: '欧美剧集' }],
              items: [
                {
                  id: 'series-1',
                  title: '权力的游戏',
                  year: '2011',
                  mediaType: 'series',
                  type: 'series',
                  poster: '',
                  overview: '维斯特洛大陆的史诗。',
                  source: 'managed',
                  category: '欧美剧集',
                  categoryId: 'cat-1',
                  resolution: '2160p',
                },
                {
                  id: 'movie-1',
                  title: '沙丘2',
                  year: '2024',
                  mediaType: 'movie',
                  type: 'movie',
                  poster: '',
                  overview: '厄拉科斯星。',
                  source: 'managed',
                  resolution: '2160p',
                },
              ],
            },
          },
        })
      }
      if (parentId === 'series-1') {
        return route.fulfill({
          json: {
            data: {
              source: 'managed',
              parentId: 'series-1',
              page: 1,
              pageSize: 24,
              total: 1,
              workTotal: 1,
              items: [
                {
                  id: 'season-1',
                  title: '第 1 季',
                  year: '2011',
                  mediaType: 'series',
                  type: 'season',
                  season: 1,
                  episodeCount: 10,
                  poster: '',
                  overview: '',
                  source: 'managed',
                },
              ],
            },
          },
        })
      }
      return route.fulfill({
        json: {
          data: {
            source: 'managed',
            parentId: 'season-1',
            page: 1,
            pageSize: 24,
            total: 1,
            workTotal: 1,
            items: [
              {
                id: 'ep-1',
                title: '第 1 集 · 凛冬将至',
                year: '2011',
                mediaType: 'series',
                type: 'episode',
                season: 1,
                episode: 1,
                poster: '',
                overview: '临冬城迎来国王。',
                source: 'managed',
                resolution: '2160p',
              },
            ],
          },
        },
      })
    })

    await page.route('**/api/v1/media/library/managed/ep-1', (route) =>
      route.fulfill({
        json: {
          data: {
            id: 'ep-1',
            title: patchedTitle || '第 1 集 · 凛冬将至',
            year: '2011',
            mediaType: 'series',
            type: 'episode',
            season: 1,
            episode: 1,
            filePath: '/115/TV/Game.of.Thrones/Season 01/S01E01.2160p.mkv',
            fileSize: 8 * 1024 ** 3,
            size: 8 * 1024 ** 3,
            assetCount: 1,
            versionCount: 1,
            aggregate: false,
            overview: '临冬城迎来国王。',
            poster: '',
            rating: 9.2,
            resolution: '2160p',
            resolutions: [],
            source: 'managed',
            metadata: {},
          },
        },
      }),
    )

    await page.route('**/api/v1/media/library/managed/ep-1/metadata', (route) => {
      if (route.request().method() === 'PATCH') {
        const body = route.request().postDataJSON() as { set?: { title?: string } }
        patchedTitle = body.set?.title || patchedTitle
        return route.fulfill({ json: { data: { revision: 2, values: { title: patchedTitle } } } })
      }
      return route.fulfill({ json: { data: { revision: 1, targetKey: 'ep-1', values: { title: '第 1 集 · 凛冬将至' } } } })
    })

    await page.goto('/library')
    await expect(page.getByRole('heading', { level: 1, name: '媒体库' })).toBeVisible()
    await expect(page.getByRole('button', { name: /权力的游戏/ })).toBeVisible()

    // 剧集 -> 季 -> 集 -> 单集文件路径
    await page.getByRole('button', { name: /权力的游戏/ }).click()
    await expect(page.getByRole('button', { name: /第 1 季/ })).toBeVisible()
    await page.getByRole('button', { name: /第 1 季/ }).click()
    await expect(page.getByRole('button', { name: /第 1 集 · 凛冬将至/ })).toBeVisible()
    await page.getByRole('button', { name: /第 1 集 · 凛冬将至/ }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('/115/TV/Game.of.Thrones/Season 01/S01E01.2160p.mkv')

    // 元数据编辑
    await dialog.getByRole('button', { name: '编辑元数据' }).click()
    await dialog.getByLabel('标题').fill('第 1 集 · 凛冬将至（修订）')
    await dialog.getByRole('button', { name: '保存元数据' }).click()
    await expect.poll(() => patchedTitle).toBe('第 1 集 · 凛冬将至（修订）')

    // 返回剧集（S1-14）
    await dialog.getByRole('button', { name: '返回剧集' }).click()
    await expect(page.getByRole('button', { name: /第 1 季/ })).toBeVisible()

    await page.setViewportSize({ width: 375, height: 812 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })

  test('2. 入库整理：身份修正连续两次成功（S1-03）与扫描 5xx 表单立即可用（S1-04）+ 375px', async ({ page }) => {
    await ensureLoggedIn(page)

    const identityCalls: number[] = []
    let failScanOnce = true

    await page.route('**/api/v1/media/assets?*', (route) =>
      route.fulfill({
        json: {
          data: {
            items: [
              {
                id: 'asset-1',
                title: '沙丘2',
                mediaType: 'movie',
                path: '/115/Movies/Dune.Part.Two.2024.mkv',
                state: 'ready',
                artifactsState: 'ready',
                createdAt: '2026-12-02T04:00:00Z',
                fileScoped: false,
                poster: '',
                revision: 1,
                revoked: false,
              },
            ],
            total: 1,
            page: 1,
            pageSize: 25,
          },
        },
      }),
    )
    await page.route('**/api/v1/media/assets/asset-1/identity', (route) => {
      const body = route.request().postDataJSON() as { tmdbId: number }
      identityCalls.push(body.tmdbId)
      return route.fulfill({ json: { data: { corrected: true } } })
    })
    await page.route('**/api/v1/library/scans?*', (route) =>
      route.fulfill({ json: { data: { items: [], total: 0, page: 1, pageSize: 25 } } }),
    )
    await page.route('**/api/v1/library/scans', (route) => {
      if (route.request().method() === 'POST') {
        if (failScanOnce) {
          failScanOnce = false
          return route.fulfill({ status: 500, json: { error: { code: 'scan_err', message: 'boom' } } })
        }
        return route.fulfill({ status: 202, json: { data: { id: 'scan-e2e-2' } } })
      }
      return route.fulfill({ json: { data: { items: [], total: 0, page: 1, pageSize: 25 } } })
    })

    // S1-03: 连续两次修正身份均成功，无 storage 锁
    await page.goto('/organize?tab=assets')
    await page.getByRole('button', { name: '修正身份' }).first().click()
    await page.getByLabel('TMDB ID').fill('693134')
    await page.getByRole('button', { name: '保存身份' }).click()
    await expect.poll(() => identityCalls).toEqual([693134])

    await page.getByRole('button', { name: '修正身份' }).first().click()
    await page.getByLabel('TMDB ID').fill('438631')
    await page.getByRole('button', { name: '保存身份' }).click()
    await expect.poll(() => identityCalls).toEqual([693134, 438631])

    // S1-04: 扫描 5xx 显示「扫描请求结果未知」+「核对扫描记录」，表单立即可用，二次提交直接成功
    await page.getByRole('tab', { name: /目录扫描/ }).click()
    await page.getByRole('button', { name: '发起扫描' }).click()
    await expect(page.getByText('扫描请求结果未知')).toBeVisible()
    await expect(page.getByRole('button', { name: '核对扫描记录' })).toBeVisible()
    await expect(page.getByRole('button', { name: '发起扫描' })).toBeEnabled()

    await page.getByRole('button', { name: '发起扫描' }).click()
    await expect(page.getByText(/scan-e2e-2/)).toBeVisible()

    await page.setViewportSize({ width: 375, height: 812 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })

  test('3. 文件页目录浏览、删除确认与 STRM 预览/302 预检 + 375px', async ({ page }) => {
    await ensureLoggedIn(page)

    let deleteExecuted = false
    await page.route('**/api/v1/files/roots', (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: 'root-115',
              name: '115 主存储',
              kind: 'open115',
              path: '/',
              connectionState: 'ready',
              revision: 1,
              capabilities: { list: true, move: true, delete: true },
            },
          ],
        },
      }),
    )
    await page.route('**/api/v1/files?*', (route) =>
      route.fulfill({
        json: {
          data: {
            path: '/',
            total: 2,
            page: 1,
            pageSize: 50,
            items: [
              { id: 'f-dir', name: 'Movies', path: '/Movies', isDir: true, size: 0 },
              { id: 'f-1', name: 'Dune.Part.Two.2024.mkv', path: '/Dune.Part.Two.2024.mkv', isDir: false, size: 16 * 1024 ** 3 },
            ],
          },
        },
      }),
    )
    await page.route('**/api/v1/files/preview', (route) =>
      route.fulfill({
        json: {
          data: {
            id: 'op-1',
            digest: 'dig-1',
            operation: 'delete',
            backendKind: 'open115',
            connectionId: 'root-115',
            category: '',
            expiresAt: '2026-12-02T12:00:00Z',
            items: [],
            media: {},
            originFingerprint: '',
            revision: 1,
            root: '/',
            steps: [],
          },
        },
      }),
    )
    await page.route('**/api/v1/files/operations/op-1/execute', (route) => {
      deleteExecuted = true
      return route.fulfill({ json: { data: { id: 'op-1', state: 'succeeded' } } })
    })
    await page.route('**/api/v1/strm/preview', (route) =>
      route.fulfill({
        json: {
          data: {
            url: 'https://media.example.test/api/v1/cloudStorage/strm302?path=%2F115%2FMovies%2FDune.mkv',
            content: 'https://media.example.test/api/v1/cloudStorage/strm302?path=%2F115%2FMovies%2FDune.mkv',
            warning: '',
          },
        },
      }),
    )
    await page.route('**/api/v1/diagnostics/playback/preflight', (route) =>
      route.fulfill({
        json: {
          data: {
            cloudConfigured: true,
            cloudSource: 'open115',
            legacyKeyEnabled: false,
            playbackResolveTimeoutMs: 8000,
            realPlayerVerified: true,
          },
        },
      }),
    )

    await page.goto('/files?tab=browser')
    await expect(page.getByText('Dune.Part.Two.2024.mkv')).toBeVisible()
    await page.getByRole('button', { name: '删除' }).nth(1).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认删除' }).click()
    await expect.poll(() => deleteExecuted).toBe(true)

    await page.getByRole('tab', { name: /STRM 生成预览/ }).click()
    await page.getByRole('button', { name: '预览 STRM 内容' }).click()
    await expect(page.getByText(/strm302/)).toBeVisible()

    await page.getByRole('tab', { name: /STRM 工具与诊断/ }).click()
    await expect(page.getByText('8000 ms')).toBeVisible()

    await page.setViewportSize({ width: 375, height: 812 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })

  test('4. 播放服务 7 标签、未配置公网地址提示与跳转（S1-17）、UA 前缀匹配（S1-32）、保留天数（S1-25）、默认全部状态批量重试恢复（S1-06）+ 375px', async ({
    page,
  }) => {
    await ensureLoggedIn(page)

    let uaAllowBody: Record<string, unknown> | null = null
    let savedRetentionDays = 90
    let bulkRetryBody: Record<string, unknown> | null = null

    await page.route('**/api/v1/media-server/native/settings', (route) =>
      route.fulfill({
        json: {
          data: {
            enabled: true,
            serverName: 'Media Tool 内置播放',
            listenAddress: '0.0.0.0',
            listenPort: '8096',
            publicUrl: '',
            addressSource: 'settings',
            addressStatus: 'missing_public_url',
            revision: 1,
          },
        },
      }),
    )
    await page.route('**/api/v1/media-server/native/library-mappings?*', (route) =>
      route.fulfill({ json: { data: { items: [{ id: 'm1', name: '4K 电影', collectionType: 'movies', assetCount: 12, groupName: '默认' }], total: 1, page: 1, pageSize: 25 } } }),
    )
    await page.route('**/api/v1/media-server/users?*', (route) =>
      route.fulfill({ json: { data: { items: [], total: 0, page: 1, pageSize: 25 } } }),
    )
    await page.route('**/api/v1/media-server/playback-statistics?*', (route) =>
      route.fulfill({ json: { data: { count: 12, movies: 4, series: 2, episodes: 8, seconds: 3600, top: [], trend: [] } } }),
    )
    await page.route('**/api/v1/media-server/playback-events?*', (route) =>
      route.fulfill({ json: { data: { items: [], total: 0, page: 1, pageSize: 25 } } }),
    )
    await page.route('**/api/v1/media-server/playback-ips?*', (route) =>
      route.fulfill({ json: { data: { items: [], total: 0, page: 1, pageSize: 25 } } }),
    )
    await page.route('**/api/v1/player-access/ip-blocklist?*', (route) =>
      route.fulfill({ json: { data: { items: [], total: 0, page: 1, pageSize: 25, revision: 1 } } }),
    )
    await page.route('**/api/v1/player-access/policy', (route) =>
      route.fulfill({ json: { data: { enabled: true, mode: 'allowlist', revision: 2, rules: [], blacklistRules: [], updatedAt: '2026-12-02T04:00:00Z' } } }),
    )
    await page.route('**/api/v1/player-access/observations?*', (route) =>
      route.fulfill({
        json: {
          data: {
            items: [{ id: 'obs-1', userAgent: 'Infuse/8.0.1 (AppleTV)', allowedCount: 9, deniedCount: 0, lastAllowed: true }],
            total: 1,
            page: 1,
            pageSize: 25,
          },
        },
      }),
    )
    await page.route('**/api/v1/player-access/observations/obs-1/allow', (route) => {
      uaAllowBody = route.request().postDataJSON() as Record<string, unknown>
      return route.fulfill({ json: { data: { enabled: true, mode: 'allowlist', revision: 3, rules: [], blacklistRules: [], updatedAt: '2026-12-02T04:00:00Z' } } })
    })
    await page.route('**/api/v1/media-server/native/processing', (route) =>
      route.fulfill({
        json: {
          data: {
            capacity: { queued: 0, running: 0 },
            probe: [],
            still: [],
            settings: { enabled: true, probeEnabled: true, stillsEnabled: true, revision: 1 },
          },
        },
      }),
    )
    await page.route('**/api/v1/media-server/native/processing/tasks*', (route) =>
      route.fulfill({ json: { data: { items: [{ id: 'pt-1', name: '沙丘2', state: 'failed', attempts: 1, errorReason: '' }], total: 1, page: 1, pageSize: 25 } } }),
    )
    await page.route('**/api/v1/media-server/native/processing/retry', (route) => {
      bulkRetryBody = route.request().postDataJSON() as Record<string, unknown>
      return route.fulfill({ status: 202, json: { data: { queued: 1, selected: 1, skipped: 0, failed: 0, limitReached: false } } })
    })
    await page.route('**/api/v1/settings/application', (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON() as { value: { playbackRetentionDays: number } }
        savedRetentionDays = body.value.playbackRetentionDays
        return route.fulfill({ json: { data: { revision: 2, value: { ...body.value } } } })
      }
      return route.fulfill({
        json: {
          data: {
            revision: 1,
            value: {
              playbackRetentionDays: savedRetentionDays,
              movieTemplate: '',
              seriesTemplate: '',
              cleanupAfterImport: false,
              searchCacheSeconds: 600,
              tmdbCacheSeconds: 86400,
              subscriptionCron: '*/30 * * * *',
              trustedProxyCidrs: [],
              access: {},
              logging: { retentionDays: 7 },
              scraping: {},
            },
          },
        },
      })
    })

    await page.goto('/playback?tab=settings')
    await expect(page.getByRole('heading', { level: 1, name: '播放服务' })).toBeVisible()
    // S1-17: 显式提示未配置公网地址、不暴露 missing_public_url、来源为后台系统设置无需重启
    await expect(page.getByText('未配置公网地址').first()).toBeVisible()
    await expect(page.locator('main')).not.toContainText('missing_public_url')
    await expect(page.getByText(/无需重启服务/)).toBeVisible()

    // 依次巡检媒体库映射、媒体用户、播放统计、IP 黑名单
    await page.getByRole('tab', { name: /媒体库映射/ }).click()
    await expect(page.getByText('4K 电影')).toBeVisible()
    await page.getByRole('tab', { name: /媒体用户/ }).click()
    await expect(page.getByText('播放用户与设备')).toBeVisible()
    await page.getByRole('tab', { name: /播放统计/ }).click()
    await expect(page.getByText('播放总次数')).toBeVisible()
    await page.getByRole('tab', { name: /IP 黑名单/ }).click()
    await expect(page.getByText('IP 访问封禁列表')).toBeVisible()

    // S1-32: 播放器准入 -> 加入白名单选择「前缀匹配」
    await page.getByRole('tab', { name: /播放器准入/ }).click()
    await page.getByRole('button', { name: '加入白名单' }).first().click()
    const uaDlg = page.getByRole('dialog')
    await uaDlg.getByRole('combobox', { name: 'UA 匹配方式' }).click()
    await page.getByRole('option', { name: '前缀匹配' }).click()
    await uaDlg.getByRole('button', { name: '确认加入' }).click()
    await expect.poll(() => uaAllowBody).toMatchObject({ matchType: 'prefix' })

    // S1-25 & S1-06: 保留天数保存回显 + 默认全部状态批量重试后按钮正常恢复
    await page.getByRole('tab', { name: /预处理/ }).click()
    await page.getByLabel('播放统计保留天数').fill('120')
    await page.getByRole('button', { name: '保存保留天数' }).click()
    await expect.poll(() => savedRetentionDays).toBe(120)

    await page.getByRole('button', { name: '批量重试失败任务' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认批量重试' }).click()
    await expect.poll(() => bulkRetryBody).toEqual({ bulk: true, confirmed: true, state: '' })
    await expect(page.getByRole('button', { name: '批量重试失败任务' })).toBeEnabled()

    // 跳转设置检查（S1-17）
    await page.getByRole('tab', { name: /服务设置/ }).click()
    await page.getByRole('button', { name: /前往通用与访问设置/ }).click()
    await expect(page).toHaveURL(/\/settings\?tab=general/)

    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/playback?tab=settings')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })
})
