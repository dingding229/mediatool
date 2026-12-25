import { expect, test } from '@playwright/test'
import { ensureLoggedIn, fulfillApiError, fulfillTyped, type components } from './helpers/typed-route'

test.describe('S4 Batch 4 Media & Playback E2E (Library / Organize / Files / Playback)', () => {
  test('1. 媒体库海报墙与剧集 → 季 → 单集文件路径 + 字幕轨道（h3a）→ 返回剧集 + 元数据编辑 + 375px（S1-14）', async ({
    page,
  }) => {
    await ensureLoggedIn(page)

    let patchedTitle = ''
    await page.route('**/api/v1/media/library?*', (route) => {
      const url = new URL(route.request().url())
      const parentId = url.searchParams.get('parentId')
      if (!parentId) {
        return fulfillTyped(route, '/api/v1/media/library', 'get', {
          data: {
            source: 'managed',
            page: 1,
            pageSize: 24,
            total: 2,
            workTotal: 2,
            categories: [{ id: 'cat-1', name: '欧美剧集', group: 'series' }],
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
        })
      }
      if (parentId === 'series-1') {
        return fulfillTyped(route, '/api/v1/media/library', 'get', {
          data: {
            source: 'managed',
            parentId: 'series-1',
            page: 1,
            pageSize: 24,
            total: 1,
            workTotal: 1,
            categories: [],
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
        })
      }
      return fulfillTyped(route, '/api/v1/media/library', 'get', {
        data: {
          source: 'managed',
          parentId: 'season-1',
          page: 1,
          pageSize: 24,
          total: 1,
          workTotal: 1,
          categories: [],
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
      })
    })

    await page.route('**/api/v1/media/library/managed/ep-1', (route) =>
      fulfillTyped(route, '/api/v1/media/library/managed/{id}', 'get', {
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
      }),
    )

    await page.route('**/api/v1/media/library/managed/ep-1/subtitles', (route) =>
      fulfillTyped(route, '/api/v1/media/library/managed/{id}/subtitles', 'get', {
        data: {
          selectedAssetId: 'asset-ep-1',
          versions: [{ id: 'asset-ep-1', name: 'S01E01.2160p.mkv', season: 1, episode: 1 }],
          groups: [
            {
              assetId: 'asset-ep-1',
              versions: [],
              items: [
                {
                  id: 'sub-1',
                  assetId: 'asset-ep-1',
                  filename: 'S01E01.zh-CN.ass',
                  extension: 'ass',
                  language: 'zh-CN',
                  languageTags: ['zh-CN'],
                  title: '简体中文',
                  source: 'sidecar',
                  index: 0,
                  size: 65536,
                  revision: 1,
                  default: true,
                  forced: false,
                  hidden: false,
                  deleting: false,
                },
              ],
            },
          ],
        },
      }),
    )

    await page.route('**/api/v1/media/library/managed/ep-1/metadata', (route) => {
      if (route.request().method() === 'PATCH') {
        const body = route.request().postDataJSON() as { set?: { title?: string } }
        patchedTitle = body.set?.title || patchedTitle
        return fulfillTyped(route, '/api/v1/media/library/managed/{id}/metadata', 'patch', {
          data: {
            revision: 2,
            targetKey: 'ep-1',
            effective: { title: patchedTitle },
            overrides: { title: patchedTitle },
          },
        })
      }
      return fulfillTyped(route, '/api/v1/media/library/managed/{id}/metadata', 'get', {
        data: {
          revision: 1,
          targetKey: 'ep-1',
          effective: { title: '第 1 集 · 凛冬将至' },
          overrides: {},
        },
      })
    })

    await page.goto('/library')
    await expect(page.getByRole('heading', { level: 1, name: '媒体库' })).toBeVisible()
    await expect(page.getByRole('button', { name: /权力的游戏/ })).toBeVisible()

    // 剧集 -> 季 -> 集 -> 单集文件路径 + 字幕轨道（h3a-subtitles）
    await page.getByRole('button', { name: /权力的游戏/ }).click()
    await expect(page.getByRole('button', { name: /第 1 季/ })).toBeVisible()
    await page.getByRole('button', { name: /第 1 季/ }).click()
    await expect(page.getByRole('button', { name: /第 1 集 · 凛冬将至/ })).toBeVisible()
    await page.getByRole('button', { name: /第 1 集 · 凛冬将至/ }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('/115/TV/Game.of.Thrones/Season 01/S01E01.2160p.mkv')
    await expect(dialog).toContainText('S01E01.zh-CN.ass')
    await expect(dialog).toContainText('zh-CN')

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
      fulfillTyped(route, '/api/v1/media/assets', 'get', {
        data: {
          items: [
            {
              id: 'asset-1',
              title: '沙丘2',
              mediaType: 'movie',
              tmdbId: 693134,
              season: null,
              episodes: [],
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
      }),
    )
    await page.route('**/api/v1/media/assets/asset-1/identity', (route) => {
      const body = route.request().postDataJSON() as { tmdbId: number }
      identityCalls.push(body.tmdbId)
      return fulfillTyped(route, '/api/v1/media/assets/{id}/identity', 'post', { data: { corrected: true } })
    })
    await page.route('**/api/v1/library/scans?*', (route) =>
      fulfillTyped(route, '/api/v1/library/scans', 'get', {
        data: { items: [], total: 0, page: 1, pageSize: 25 },
      }),
    )
    await page.route('**/api/v1/library/scans', (route) => {
      if (route.request().method() === 'POST') {
        if (failScanOnce) {
          failScanOnce = false
          return fulfillApiError(route, 500, 'scan_err', 'boom')
        }
        return fulfillTyped(route, '/api/v1/library/scans', 'post', { data: { id: 'scan-e2e-2' } }, 202)
      }
      return fulfillTyped(route, '/api/v1/library/scans', 'get', {
        data: { items: [], total: 0, page: 1, pageSize: 25 },
      })
    })

    // S10: 待确认候选无身份禁用批量确认，识别后发送真实 tmdbId（绝不传 0）
    let batchConfirmBody: {
      items?: Array<{ id: string; confirmation: { tmdbId: number; mediaType: string } }>
    } | null = null
    await page.route('**/api/v1/library/candidates?*', (route) =>
      fulfillTyped(route, '/api/v1/library/candidates', 'get', {
        data: {
          items: [
            {
              id: 'cand-unrec',
              name: 'Unknown.Video.mkv',
              path: '/115/Unknown.Video.mkv',
              size: 1024,
              state: 'pending',
              revision: 1,
            },
            {
              id: 'cand-rec',
              name: 'Dune.Part.Two.2024.2160p.mkv',
              path: '/115/Dune.Part.Two.2024.2160p.mkv',
              size: 2048,
              state: 'pending',
              revision: 2,
            },
          ],
          total: 2,
          page: 1,
          pageSize: 25,
        },
      }),
    )
    await page.route('**/api/v1/library/candidates/cand-rec/recognize', (route) =>
      fulfillTyped(route, '/api/v1/library/candidates/{id}/recognize', 'post', {
        data: {
          candidate: {
            id: 'cand-rec',
            name: 'Dune.Part.Two.2024.2160p.mkv',
            path: '/115/Dune.Part.Two.2024.2160p.mkv',
            size: 2048,
            state: 'pending',
            revision: 2,
          },
          selected: {
            id: 693134,
            mediaType: 'movie',
            title: '沙丘2',
            overview: '',
            posterPath: '',
            year: '2024',
          },
          matches: [
            {
              id: 693134,
              mediaType: 'movie',
              title: '沙丘2',
              overview: '',
              posterPath: '',
              year: '2024',
            },
          ],
        },
      }),
    )
    await page.route('**/api/v1/library/candidates/batch-confirm', (route) => {
      batchConfirmBody = route.request().postDataJSON() as typeof batchConfirmBody
      return fulfillTyped(route, '/api/v1/library/candidates/batch-confirm', 'post', {
        data: [{ id: 'cand-rec', succeeded: true, assetId: 'asset-new' }],
      })
    })
    await page.route('**/api/v1/library/scan-schedules', (route) =>
      fulfillTyped(route, '/api/v1/library/scan-schedules', 'get', { data: [] }),
    )

    await page.goto('/organize?tab=candidates')
    await page.getByLabel('选择 Unknown.Video.mkv').click()
    await expect(page.getByTestId('batch-confirm-blocked-reason')).toBeVisible()
    await expect(page.getByRole('button', { name: /批量确认入库/ })).toBeDisabled()
    await page.getByLabel('选择 Unknown.Video.mkv').click()
    await page.getByRole('button', { name: '重新识别' }).nth(1).click()
    await expect(page.getByText(/已识别：沙丘2/)).toBeVisible()
    await page.getByLabel('选择 Dune.Part.Two.2024.2160p.mkv').click()
    await expect(page.getByRole('button', { name: /批量确认入库/ })).toBeEnabled()
    await page.getByRole('button', { name: /批量确认入库/ }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认批量入库' }).click()
    await expect.poll(() => batchConfirmBody?.items?.[0]?.confirmation?.tmdbId).toBe(693134)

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
      fulfillTyped(route, '/api/v1/files/roots', 'get', {
        data: [
          {
            id: 'root-115',
            name: '115 主存储',
            kind: 'open115',
            path: '/',
            connectionState: 'ready',
            revision: 1,
            capabilities: { read: true, write: true, move: true, recycle: true, readOnly: false, role: 'primary' },
          },
        ],
      }),
    )
    await page.route('**/api/v1/files?*', (route) =>
      fulfillTyped(route, '/api/v1/files', 'get', {
        data: {
          root: {
            id: 'root-115',
            name: '115 主存储',
            kind: 'cloud',
            path: '/115',
            connectionState: 'ready',
            revision: 1,
            capabilities: { read: true, write: true, move: true, recycle: true, readOnly: false, role: 'primary' },
          },
          capabilities: { read: true, write: true, move: true, recycle: true, readOnly: false, role: 'primary' },
          path: '.',
          total: 2,
          offset: 0,
          limit: 50,
          items: [
            { id: 'f-dir', name: 'Movies', path: 'Movies', directory: true, size: 0 },
            {
              id: 'f-1',
              name: 'Dune.Part.Two.2024.mkv',
              path: 'Dune.Part.Two.2024.mkv',
              directory: false,
              size: 16 * 1024 ** 3,
            },
          ],
        },
      }),
    )
    await page.route('**/api/v1/files/preview', (route) =>
      fulfillTyped(route, '/api/v1/files/preview', 'post', {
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
      }),
    )
    await page.route('**/api/v1/files/operations/op-1/execute', (route) => {
      deleteExecuted = true
      return fulfillTyped(route, '/api/v1/files/operations/{id}/execute', 'post', {
        data: { id: 'op-1', state: 'succeeded' },
      })
    })
    await page.route('**/api/v1/strm/preview', (route) =>
      fulfillTyped(route, '/api/v1/strm/preview', 'post', {
        data: {
          url: 'https://media.example.test/api/v1/cloudStorage/strm302?path=%2F115%2FMovies%2FDune.mkv',
          content: 'https://media.example.test/api/v1/cloudStorage/strm302?path=%2F115%2FMovies%2FDune.mkv',
          warning: '',
        },
      }),
    )
    await page.route('**/api/v1/diagnostics/playback/preflight', (route) =>
      fulfillTyped(route, '/api/v1/diagnostics/playback/preflight', 'get', {
        data: {
          cloudConfigured: true,
          cloudSource: 'open115',
          legacyKeyEnabled: false,
          playbackResolveTimeoutMs: 8000,
          realPlayerVerified: true,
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

  test('4. 播放服务 7 标签全量行为：公网地址提示（S1-17）、用户增删（h2b/i8）、统计区间与 IP 地理（f7/h2a）、UA 策略与前缀匹配（i9/S1-32）、IP 封禁增删（t11）、保留天数（S1-25）、批量重试恢复（S1-06）+ 375px', async ({
    page,
  }) => {
    await ensureLoggedIn(page)

    let uaAllowBody: Record<string, unknown> | null = null
    let policyPutBody: Record<string, unknown> | null = null
    let savedRetentionDays = 90
    let bulkRetryBody: Record<string, unknown> | null = null
    const statsDaysSeen: string[] = []
    const ipDaysSeen: string[] = []
    let users: Array<{
      id: string
      username: string
      displayName: string
      enabled: boolean
      revision: number
      createdAt: string
      updatedAt: string
    }> = []
    let ipBlocks: Array<{
      id: string
      network: string
      note: string
      createdAt: string
    }> = []

    await page.route('**/api/v1/media-server/native/settings', (route) =>
      fulfillTyped(route, '/api/v1/media-server/native/settings', 'get', {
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
      }),
    )
    await page.route('**/api/v1/media-server/native/library-mappings?*', (route) =>
      fulfillTyped(route, '/api/v1/media-server/native/library-mappings', 'get', {
        data: {
          items: [{ id: 'm1', name: '4K 电影', collectionType: 'movies', assetCount: 12, groupName: '默认' }],
          total: 1,
          limit: 25,
          startIndex: 0,
        },
      }),
    )
    await page.route('**/api/v1/media-server/users?*', (route) =>
      fulfillTyped(route, '/api/v1/media-server/users', 'get', {
        data: { items: users, total: users.length, page: 1, pageSize: 25 },
      }),
    )
    await page.route('**/api/v1/media-server/users', (route) => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON() as { username: string; displayName?: string }
        const created = {
          id: 'mu-1',
          username: body.username,
          displayName: body.displayName || body.username,
          enabled: true,
          revision: 1,
          createdAt: '2026-12-02T04:00:00Z',
          updatedAt: '2026-12-02T04:00:00Z',
        }
        users = [created, ...users]
        return fulfillTyped(route, '/api/v1/media-server/users', 'post', { data: created }, 201)
      }
      return fulfillTyped(route, '/api/v1/media-server/users', 'get', {
        data: { items: users, total: users.length, page: 1, pageSize: 25 },
      })
    })
    await page.route('**/api/v1/media-server/users/*', (route) => {
      if (route.request().method() === 'DELETE') {
        users = []
        return fulfillTyped(route, '/api/v1/media-server/users/{id}', 'delete', { data: { done: true } })
      }
      return route.continue()
    })
    await page.route('**/api/v1/media-server/playback-statistics?*', (route) => {
      const days = new URL(route.request().url()).searchParams.get('days') || '7'
      statsDaysSeen.push(days)
      return fulfillTyped(route, '/api/v1/media-server/playback-statistics', 'get', {
        data: {
          count: days === '30' ? 42 : 12,
          movies: 4,
          series: 2,
          episodes: 8,
          seconds: 3600,
          top: [],
          trend: [],
        },
      })
    })
    await page.route('**/api/v1/media-server/playback-events?*', (route) =>
      fulfillTyped(route, '/api/v1/media-server/playback-events', 'get', {
        data: { items: [], total: 0, limit: 25, startIndex: 0 },
      }),
    )
    await page.route('**/api/v1/media-server/playback-ips?*', (route) => {
      const days = new URL(route.request().url()).searchParams.get('days') || '7'
      ipDaysSeen.push(days)
      return fulfillTyped(route, '/api/v1/media-server/playback-ips', 'get', {
        data: {
          items: [
            {
              ip: '113.108.12.34',
              country: '中国',
              province: '广东',
              city: '深圳',
              location: '中国 广东 深圳',
              isp: '电信',
              count: 18,
              devices: 1,
              differentRegion: false,
              direct302Count: 18,
              firstSeenAt: '2026-12-01T04:00:00Z',
              lastSeenAt: '2026-12-02T04:00:00Z',
              newIP: false,
              sessionCount: 3,
              users: 1,
              accounts: [{ id: 'u1', name: 'alice' }],
              clients: [{ id: 'c1', name: 'AppleTV', client: 'Infuse' }],
            },
          ],
          summary: {
            activeUsers: 1,
            uniqueIPs: 1,
            regions: 1,
            primaryRegion: '中国 广东 深圳',
            cities: [],
            provinces: [],
            operators: [],
          },
          total: 1,
          limit: 25,
          startIndex: 0,
        },
      })
    })
    await page.route('**/api/v1/player-access/ip-blocklist?*', (route) =>
      fulfillTyped(route, '/api/v1/player-access/ip-blocklist', 'get', {
        data: { items: ipBlocks, total: ipBlocks.length, revision: 1, currentIp: '127.0.0.1' },
      }),
    )
    await page.route('**/api/v1/player-access/ip-blocklist', (route) => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON() as { network: string; note?: string }
        ipBlocks = [
          {
            id: 'blk-1',
            network: body.network,
            note: body.note || '',
            createdAt: '2026-12-02T04:00:00Z',
          },
        ]
        return fulfillTyped(route, '/api/v1/player-access/ip-blocklist', 'post', { data: { revision: 2 } })
      }
      return fulfillTyped(route, '/api/v1/player-access/ip-blocklist', 'get', {
        data: { items: ipBlocks, total: ipBlocks.length, revision: 1, currentIp: '127.0.0.1' },
      })
    })
    await page.route('**/api/v1/player-access/ip-blocklist/*', (route) => {
      if (route.request().method() === 'DELETE') {
        ipBlocks = []
        return fulfillTyped(route, '/api/v1/player-access/ip-blocklist/{id}', 'delete', { data: { revision: 3 } })
      }
      return route.continue()
    })
    await page.route('**/api/v1/player-access/policy', (route) => {
      if (route.request().method() === 'PUT') {
        policyPutBody = route.request().postDataJSON() as Record<string, unknown>
        return fulfillTyped(route, '/api/v1/player-access/policy', 'put', {
          data: {
            enabled: Boolean(policyPutBody.enabled),
            mode: String(policyPutBody.mode || 'allowlist'),
            revision: 3,
            rules: [],
            blacklistRules: [],
            updatedAt: '2026-12-02T04:00:00Z',
          },
        })
      }
      return fulfillTyped(route, '/api/v1/player-access/policy', 'get', {
        data: {
          enabled: true,
          mode: 'allowlist',
          revision: 2,
          rules: [],
          blacklistRules: [],
          updatedAt: '2026-12-02T04:00:00Z',
        },
      })
    })
    await page.route('**/api/v1/player-access/observations?*', (route) =>
      fulfillTyped(route, '/api/v1/player-access/observations', 'get', {
        data: {
          items: [{ id: 'obs-1', userAgent: 'Infuse/8.0.1 (AppleTV)', allowedCount: 9, deniedCount: 0, lastAllowed: true }],
          total: 1,
          page: 1,
          pageSize: 25,
        },
      }),
    )
    await page.route('**/api/v1/player-access/observations/obs-1/allow', (route) => {
      uaAllowBody = route.request().postDataJSON() as Record<string, unknown>
      return fulfillTyped(route, '/api/v1/player-access/observations/{id}/allow', 'post', {
        data: {
          enabled: true,
          mode: 'allowlist',
          revision: 3,
          rules: [],
          blacklistRules: [],
          updatedAt: '2026-12-02T04:00:00Z',
        },
      })
    })
    await page.route('**/api/v1/media-server/native/sessions*', (route) =>
      fulfillTyped(route, '/api/v1/media-server/native/sessions', 'get', {
        data: {
          items: [
            {
              id: 'sess-1',
              userId: 'u-1',
              userName: 'admin',
              deviceId: 'dev-appletv-1',
              deviceName: 'Apple TV 4K',
            },
          ],
          total: 1,
          startIndex: 0,
          limit: 50,
        },
      }),
    )
    await page.route('**/api/v1/media-server/native/processing', (route) =>
      fulfillTyped(route, '/api/v1/media-server/native/processing', 'get', {
        data: {
          capacity: { limitBytes: 1024 ** 3, reservedBytes: 0, unknownSizes: 0, usedBytes: 0 },
          probe: [],
          still: [],
          settings: { enabled: true, probeEnabled: true, stillsEnabled: true, revision: 1 },
        },
      }),
    )
    await page.route('**/api/v1/media-server/native/processing/tasks*', (route) =>
      fulfillTyped(route, '/api/v1/media-server/native/processing/tasks', 'get', {
        data: {
          items: [{ id: 'pt-1', name: '沙丘2', state: 'failed', attempts: 1, errorReason: '' }],
          total: 1,
          page: 1,
          pageSize: 25,
        },
      }),
    )
    await page.route('**/api/v1/media-server/native/processing/retry', (route) => {
      bulkRetryBody = route.request().postDataJSON() as Record<string, unknown>
      return fulfillTyped(
        route,
        '/api/v1/media-server/native/processing/retry',
        'post',
        { data: { queued: 1, selected: 1, skipped: 0, failed: 0, limitReached: false } },
        202,
      )
    })
    await page.route('**/api/v1/settings/application', (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON() as { value: components['schemas']['modules_settings_Value'] }
        savedRetentionDays = body.value.playbackRetentionDays
        return fulfillTyped(route, '/api/v1/settings/application', 'put', {
          data: { revision: 2, value: { ...body.value } },
        })
      }
      return fulfillTyped(route, '/api/v1/settings/application', 'get', {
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
      })
    })

    await page.goto('/playback?tab=settings')
    await expect(page.getByRole('heading', { level: 1, name: '播放服务' })).toBeVisible()
    // S1-17: 显式提示未配置公网地址、不暴露 missing_public_url、来源为后台系统设置无需重启
    await expect(page.getByText('未配置公网地址').first()).toBeVisible()
    await expect(page.locator('main')).not.toContainText('missing_public_url')
    await expect(page.getByText(/无需重启服务/)).toBeVisible()

    // 在线会话与媒体库映射
    await page.getByRole('tab', { name: /在线会话/ }).click()
    await expect(page.getByTestId('playback-sessions-card')).toBeVisible()
    await expect(page.getByText('4K 电影')).toBeVisible()

    // h2b / i8: 媒体用户增删
    await page.getByRole('tab', { name: /媒体用户/ }).click()
    await expect(page.getByText('播放用户与设备')).toBeVisible()
    await page.getByRole('button', { name: '新建媒体用户' }).first().click()
    const userDlg = page.getByRole('dialog')
    await userDlg.getByLabel('用户名').fill('family_guest')
    await userDlg.getByLabel('初始密码').fill('GuestPass#2026')
    await userDlg.getByRole('button', { name: '创建用户' }).click()
    await expect(page.getByText('family_guest', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '删除' }).first().click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认删除' }).click()
    await expect(page.getByText('family_guest', { exact: true })).toHaveCount(0)

    // f7 / h2a: 播放统计区间筛选（7 天 -> 30 天）与 IP 地理归属地展示
    await page.getByRole('tab', { name: /播放统计/ }).click()
    await expect(page.getByText('播放总次数')).toBeVisible()
    await expect(page.getByText('113.108.12.34')).toBeVisible()
    await expect(page.getByText('中国 广东 深圳')).toBeVisible()
    await page.getByRole('combobox', { name: '统计天数' }).click()
    await page.getByRole('option', { name: '近 30 天' }).click()
    await expect.poll(() => statsDaysSeen.includes('30')).toBe(true)
    await expect.poll(() => ipDaysSeen.includes('30')).toBe(true)
    await expect(page.getByText('42', { exact: true })).toBeVisible()

    // t11: IP 黑名单新增与删除
    await page.getByRole('tab', { name: /IP 黑名单/ }).click()
    await expect(page.getByText('IP 访问封禁列表')).toBeVisible()
    await page.getByLabel('封禁 IP 或网段').fill('203.0.113.0/24')
    await page.getByLabel('封禁备注').fill('测试封禁网段')
    await page.getByRole('button', { name: '添加封禁' }).click()
    await expect(page.getByText('203.0.113.0/24')).toBeVisible()
    await page.getByRole('button', { name: '移除' }).first().click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认移除' }).click()
    await expect(page.getByText('203.0.113.0/24')).toHaveCount(0)

    // i9 / S1-32: 播放器准入策略展示 + 加入白名单选择「前缀匹配」
    await page.getByRole('tab', { name: /播放器准入/ }).click()
    await expect(page.getByText('策略已启用')).toBeVisible()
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
    await expect.poll(() => bulkRetryBody).toEqual({ bulk: true, confirmed: true, kind: 'probe', state: '' })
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

  test('5. S11 媒体库字幕上传/编辑/删除 + 图片编辑面板 + 元数据恢复为刮削值', async ({ page }) => {
    await ensureLoggedIn(page)

    let uploadedSubs: Array<{
      id: string
      title: string
      language: string
      format: string
      source: string
      isDefault: boolean
      isForced: boolean
      canEdit: boolean
      canDelete: boolean
    }> = []
    let resetPayload: Record<string, unknown> | null = null

    await page.route('**/api/v1/media/library?*', (route) =>
      fulfillTyped(route, '/api/v1/media/library', 'get', {
        data: {
          source: 'managed',
          page: 1,
          pageSize: 24,
          total: 1,
          workTotal: 1,
          categories: [],
          items: [
            {
              id: 'movie-s11',
              title: '星际穿越',
              year: '2014',
              mediaType: 'movie',
              type: 'movie',
              poster: '',
              overview: '穿越虫洞寻找新家园。',
              source: 'managed',
              resolution: '2160p',
            },
          ],
        },
      }),
    )

    await page.route('**/api/v1/media/library/managed/movie-s11', (route) =>
      fulfillTyped(route, '/api/v1/media/library/managed/{id}', 'get', {
        data: {
          id: 'movie-s11',
          title: '星际穿越',
          year: '2014',
          mediaType: 'movie',
          type: 'movie',
          filePath: '/115/Movies/Interstellar (2014)/Interstellar.2014.2160p.mkv',
          fileSize: 24 * 1024 ** 3,
          size: 24 * 1024 ** 3,
          assetCount: 1,
          source: 'managed',
          poster: '',
          overview: '穿越虫洞寻找新家园。',
          mediaFiles: [
            {
              assetId: 'asset-s11',
              fileName: 'Interstellar.2014.2160p.mkv',
              filePath: '/115/Movies/Interstellar (2014)/Interstellar.2014.2160p.mkv',
              size: 24 * 1024 ** 3,
              resolution: '2160p',
            },
          ],
        } as never,
      }),
    )

    await page.route('**/api/v1/media/library/managed/movie-s11/metadata', async (route) => {
      if (route.request().method() === 'PATCH') {
        resetPayload = route.request().postDataJSON() as Record<string, unknown>
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { revision: 2, title: '星际穿越', year: '2014', overview: '穿越虫洞寻找新家园。' } }),
        })
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            revision: 1,
            targetKey: 'movie',
            title: '星际穿越（手动修改）',
            year: '2014',
            overview: '手动简介',
            overrides: { title: true },
          },
        }),
      })
    })

    await page.route('**/api/v1/media/library/managed/movie-s11/subtitles', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            selectedAssetId: 'asset-s11',
            versions: [{ id: 'asset-s11', name: 'Interstellar.2014.2160p.mkv' }],
            groups: [
              {
                assetId: 'asset-s11',
                fileName: 'Interstellar.2014.2160p.mkv',
                items: uploadedSubs,
              },
            ],
          },
        }),
      }),
    )

    await page.route('**/api/v1/media/subtitles/identify', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { language: 'zh-Hans', encoding: 'utf-8', confidence: 0.98 } }),
      }),
    )

    await page.route('**/api/v1/media/assets/asset-s11/subtitles', (route) => {
      if (route.request().method() === 'POST') {
        uploadedSubs = [
          {
            id: 'sub-1',
            title: '简体中文',
            language: 'zh-Hans',
            format: 'srt',
            source: 'uploaded',
            isDefault: true,
            isForced: false,
            canEdit: true,
            canDelete: true,
          },
        ]
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: uploadedSubs[0] }),
        })
      }
      return route.continue()
    })

    await page.route('**/api/v1/media/library/managed/movie-s11/images', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            revision: 1,
            targetKey: 'movie',
            images: [
              { kind: 'Primary', url: '', source: 'tmdb', hasOverride: false },
              { kind: 'Backdrop', url: '', source: 'tmdb', hasOverride: false },
              { kind: 'Logo', url: '', source: 'tmdb', hasOverride: false },
            ],
          },
        }),
      }),
    )

    await page.goto('/library')
    await page.getByText('星际穿越').first().click()
    await expect(page.getByTestId('media-subtitles-panel')).toBeVisible()
    await expect(page.getByTestId('media-images-panel')).toBeVisible()

    // 上传 .srt 字幕 -> 出现在列表中
    await page.getByLabel('选择字幕文件').setInputFiles({
      name: 'interstellar.zh.srt',
      mimeType: 'application/x-subrip',
      buffer: Buffer.from('1\n00:00:01,000 --> 00:00:03,000\n你好，星际穿越。\n'),
    })
    await page.getByRole('button', { name: '上传字幕' }).click()
    await expect(page.getByTestId('subtitle-entry-row')).toHaveCount(1)
    await expect(page.getByTestId('subtitle-entry-row').first()).toContainText('简体中文')

    // 元数据恢复为刮削值（位于「编辑元数据」弹窗内）
    await page.getByRole('button', { name: '编辑元数据' }).click()
    await page.getByRole('button', { name: '恢复为刮削值' }).click()
    await expect.poll(() => resetPayload).toMatchObject({ restore: ['title', 'overview', 'year'] })
  })
})
