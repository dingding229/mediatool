import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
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

test.describe('S21 真后端读契约与全路由零报错验证（零 API Mock）', () => {
  test('1. S21-01/03/06/07：预处理任务必传 kind 且状态 ready、连接页无 503 噪音、运维排队中筛选 pending 与告警一致', async ({
    page,
  }) => {
    await ensureLoggedIn(page)

    // S21-01: /playback?tab=processing 首屏请求必须携带 kind=probe 且返回 200（不再 400）
    const probeRespPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/media-server/native/processing/tasks') &&
        res.url().includes('kind=probe') &&
        res.request().method() === 'GET',
    )
    await page.goto('/playback?tab=processing')
    const probeResp = await probeRespPromise
    expect(probeResp.status()).toBe(200)

    // 切换任务类型到「剧照截取」应发送 kind=still 且返回 200
    const stillRespPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/media-server/native/processing/tasks') &&
        res.url().includes('kind=still') &&
        res.request().method() === 'GET',
    )
    await page.getByRole('combobox', { name: '预处理任务类型' }).click()
    await page.getByRole('option', { name: '剧照截取' }).click()
    const stillResp = await stillRespPromise
    expect(stillResp.status()).toBe(200)

    // 切换状态到「已完成」应发送 state=ready（而非无效的 succeeded）且返回 200
    const readyRespPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/media-server/native/processing/tasks') &&
        res.url().includes('state=ready') &&
        res.request().method() === 'GET',
    )
    await page.getByRole('combobox', { name: '预处理任务状态' }).click()
    await page.getByRole('option', { name: '已完成' }).click()
    const readyResp = await readyRespPromise
    expect(readyResp.status()).toBe(200)

    // S21-06: 未启用 open115 时访问 /connections 不应触发 /api/v1/cloud/accounts/info 503
    const cloud503: string[] = []
    const onResp = (res: { status: () => number; url: () => string }) => {
      if (res.url().includes('/api/v1/cloud/accounts/info') && res.status() >= 400) {
        cloud503.push(`${res.status()} ${res.url()}`)
      }
    }
    page.on('response', onResp)
    await page.goto('/connections')
    await page.waitForLoadState('networkidle').catch(() => {})
    page.off('response', onResp)
    expect(cloud503).toEqual([])

    // S21-03: 运维任务队列「排队中」筛选发送 state=pending 并以中文徽章展示预置 pending 任务
    const pendingJobId = randomUUID()
    execTestSql(`
      INSERT INTO jobs(id, kind, queue, state, payload, available_at, created_at, updated_at)
      VALUES ('${pendingJobId}', 'system.check', 'default', 'pending', '{"source":"s21-pending"}'::jsonb, now() + interval '1 hour', now(), now());
    `)
    try {
      await page.goto('/ops?tab=jobs')
      const pendingRespPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/jobs/browse') &&
          res.url().includes('state=pending') &&
          res.request().method() === 'GET',
      )
      await page.getByRole('combobox', { name: '任务状态筛选' }).click()
      await page.getByRole('option', { name: '排队中' }).click()
      const pendingResp = await pendingRespPromise
      expect(pendingResp.status()).toBe(200)
      const pendingJson = (await pendingResp.json()) as { data?: { total?: number } }
      expect(pendingJson.data?.total ?? 0).toBeGreaterThanOrEqual(1)
      await expect(page.getByText('system.check').first()).toBeVisible()
      await expect(page.getByText('排队中').first()).toBeVisible()
    } finally {
      execTestSql(`DELETE FROM jobs WHERE id = '${pendingJobId}';`)
    }

    // S21-07: 运维告警页仅计入 state=active 的未确认告警（normal 不计为未确认）
    await page.goto('/ops?tab=maintenance')
    await expect(page.getByRole('button', { name: '运维告警（0）' })).toBeVisible()
  })
})
