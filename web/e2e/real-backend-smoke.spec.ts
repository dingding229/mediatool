import { expect, test } from '@playwright/test'
import { ensureLoggedIn } from './helpers/typed-route'

/**
 * A1 Real-Backend Smoke Suite (ZERO `page.route` interception).
 * Every workspace hits the live isolated Go backend (`media_tool_test` + Redis DB15)
 * and asserts real responses render without schema drift or console/page errors.
 */
test.describe.serial('A1 真后端零拦截冒烟（前 9 个工作区）', () => {
  test('1. 首页 / 连接 / 搜索 / 订阅 / 下载：真后端数据与增删闭环', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (e) => pageErrors.push(e.message))

    await ensureLoggedIn(page)

    // 1) 首页（/dashboard）— 真实主机内存、连续运行与 5 步引导
    await expect(page.getByRole('heading', { level: 1, name: '首页' })).toBeVisible()
    const runtimeCard = page.locator('.mt-card', { hasText: '服务器状态' })
    await expect(runtimeCard).toContainText(/\d+(\.\d+)?\s*(MiB|GiB|TiB|MB|GB|TB)/)
    await expect(runtimeCard).toContainText(/\d+\s*(天|小时|分钟)/)

    // 2) 连接（/connections）— 直连本地 fixture-downloader 创建、展示、删除
    await page.goto('/connections?tab=downloader')
    await expect(page.getByRole('heading', { level: 1, name: '连接' })).toBeVisible()
    await page.getByRole('button', { name: '添加下载器' }).first().click()
    await page.getByLabel('连接名称').fill('Smoke-Downloader')
    await page.getByLabel('Web API 地址').fill(process.env.E2E_DOWNLOADER_ENDPOINT || 'http://127.0.0.1:18086')
    await page.getByLabel('用户名').fill('owned-fixture-user')
    await page.getByLabel('密码').fill('owned-fixture-password')
    await page.getByLabel('下载器保存目录').fill('/downloads')
    await page.getByLabel('本程序对应目录').fill(process.env.E2E_FILE_ROOT || '/tmp')
    await page.getByRole('button', { name: '保存连接' }).click()
    await expect(page.getByText('Smoke-Downloader')).toBeVisible()
    await page.getByRole('button', { name: '删除' }).first().click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认删除' }).click()
    await expect(page.getByText('Smoke-Downloader')).toHaveCount(0)

    // 3) 搜索（/search）— 真实历史列表与检索入口
    await page.goto('/search?tab=history')
    await expect(page.getByRole('heading', { level: 1, name: '搜索' })).toBeVisible()
    await expect(page.getByRole('tab', { name: /搜索历史/ })).toBeVisible()

    // 4) 订阅（/subscriptions）— 真后端列表接口返回 200 并渲染总数
    await page.goto('/subscriptions?tab=list')
    await expect(page.getByRole('heading', { level: 1, name: '订阅' })).toBeVisible()
    await expect(page.getByText(/共 \d+ 项/).first()).toBeVisible()

    // 5) 下载（/downloads）— 真后端任务/上传/手动三标签均返回 200 并渲染总数
    await page.goto('/downloads?tab=tasks')
    await expect(page.getByRole('heading', { level: 1, name: '下载' })).toBeVisible()
    await expect(page.getByText(/共 \d+ 项/).first()).toBeVisible()
    await page.getByRole('tab', { name: /上传入库/ }).click()
    await expect(page.getByText(/共 \d+ 项/).first()).toBeVisible()

    expect(pageErrors).toEqual([])
  })

  test('2. 媒体库 / 入库整理 / 文件 / 播放服务：真后端数据与实盘增删闭环', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (e) => pageErrors.push(e.message))

    await ensureLoggedIn(page)

    // 6) 媒体库（/library）— 真后端返回总数与作品数
    await page.goto('/library')
    await expect(page.getByRole('heading', { level: 1, name: '媒体库' })).toBeVisible()
    await expect(page.getByText(/共 \d+ 项 · 作品 \d+ 部/)).toBeVisible()

    // 7) 入库整理（/organize）— 四个标签直连真后端
    await page.goto('/organize?tab=candidates')
    await expect(page.getByRole('heading', { level: 1, name: '入库整理' })).toBeVisible()
    await page.getByRole('tab', { name: /已入库资产/ }).click()
    await page.getByRole('tab', { name: /整理历史/ }).click()
    await page.getByRole('tab', { name: /目录扫描/ }).click()
    await expect(page.getByRole('button', { name: '发起扫描' })).toBeVisible()

    // 8) 文件（/files）— 真实读取 test-e2e.sh 创建的本地目录夹具（Owned Film.mkv / Owned Film.zh-CN.srt）
    await page.goto('/files?tab=browser')
    await expect(page.getByRole('heading', { level: 1, name: '文件' })).toBeVisible()
    await expect(page.getByText('Owned Film.mkv')).toBeVisible()
    await expect(page.getByText('Owned Film.zh-CN.srt')).toBeVisible()

    // 9) 播放服务（/playback）— 真实读取服务设置、创建并删除真实媒体用户、添加并移除真实 IP 封禁
    await page.goto('/playback?tab=settings')
    await expect(page.getByRole('heading', { level: 1, name: '播放服务' })).toBeVisible()
    await expect(page.getByText(/监听端口|内置播放/)).toBeVisible()

    await page.getByRole('tab', { name: /媒体用户/ }).click()
    await page.getByRole('button', { name: '新建媒体用户' }).first().click()
    const userDlg = page.getByRole('dialog')
    await userDlg.getByLabel('用户名').fill('smoke_media_user')
    await userDlg.getByLabel('初始密码').fill('SmokePass#2026')
    await userDlg.getByRole('button', { name: '创建用户' }).click()
    await expect(page.getByText('smoke_media_user')).toBeVisible()
    await page.getByRole('button', { name: '删除' }).first().click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认删除' }).click()
    await expect(page.getByText('smoke_media_user')).toHaveCount(0)

    await page.getByRole('tab', { name: /IP 黑名单/ }).click()
    await page.getByLabel('封禁 IP 或网段').fill('203.0.113.0/24')
    await page.getByLabel('封禁备注').fill('smoke-block')
    await page.getByRole('button', { name: '添加封禁' }).click()
    await expect(page.getByText('203.0.113.0/24')).toBeVisible()
    await page.getByRole('button', { name: '移除' }).first().click()
    await page.getByRole('alertdialog').getByRole('button', { name: '确认移除' }).click()
    await expect(page.getByText('203.0.113.0/24')).toHaveCount(0)

    expect(pageErrors).toEqual([])
  })
})
