import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { expect, type Page, type Route } from '@playwright/test'
import type { components, paths } from '../../src/api/generated/schema'

export const ADMIN_USER = process.env.E2E_ADMIN_USERNAME || 'e2e_admin'
export const ADMIN_PASS = process.env.E2E_ADMIN_PASSWORD || 'e2e_password_1234'
export const INIT_TOKEN = process.env.E2E_ADMIN_INITIALIZATION_TOKEN || ''

const COOKIE_CACHE_PATH = `/tmp/mediatool-e2e-cookies-${process.pid}.json`

export async function ensureLoggedIn(page: Page) {
  // Reuse authenticated admin session cookie within this worker process so fast CI runners
  // do not trip the 20/min administrator login rate limit across 21 serial tests.
  if (existsSync(COOKIE_CACHE_PATH)) {
    try {
      const cookies = JSON.parse(readFileSync(COOKIE_CACHE_PATH, 'utf8'))
      if (Array.isArray(cookies) && cookies.length > 0) {
        await page.context().addCookies(cookies)
        const sessionRes = await page.request.get('/api/v1/auth/session')
        const sessionBody = (await sessionRes.json()) as { data?: { authenticated?: boolean } }
        if (sessionBody?.data?.authenticated) {
          await page.goto('/dashboard')
          await expect(page).toHaveURL(/\/dashboard/)
          return
        }
      }
    } catch {
      // Fall through to fresh login
    }
  }

  await page.goto('/login')
  const setupRes = await page.request.get('/api/v1/auth/setup')
  const setupBody = (await setupRes.json()) as { data?: { registrationOpen?: boolean } }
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
  try {
    const cookies = await page.context().cookies()
    writeFileSync(COOKIE_CACHE_PATH, JSON.stringify(cookies))
  } catch {
    // Non-fatal cache write error
  }
}

type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete'

type OperationResponses<P extends keyof paths, M extends HttpMethod> =
  paths[P] extends Record<M, { responses: infer R }> ? R : never

type JsonContent<R, S extends number> =
  S extends keyof R
    ? R[S] extends { content: { 'application/json': infer Body } }
      ? Body
      : never
    : never

/**
 * Extracts the exact OpenAPI JSON response envelope type for a given (path, method, status).
 * Any field drift between E2E mock payloads and the generated OpenAPI schema causes `tsc --noEmit` to fail.
 */
export type ApiResponseBody<
  P extends keyof paths,
  M extends HttpMethod = 'get',
  S extends number = 200,
> = JsonContent<OperationResponses<P, M>, S>

/**
 * Recursively makes properties optional while preserving exact property names and value types.
 * Excess/renamed properties and type mismatches still fail `tsc --noEmit`.
 */
export type DeepPartial<T> = T extends (infer U)[]
  ? DeepPartial<U>[]
  : T extends Record<string, unknown>
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T

export function fulfillTyped<
  P extends keyof paths,
  M extends HttpMethod = 'get',
  S extends number = 200,
>(
  route: Route,
  _path: P,
  _method: M,
  body: DeepPartial<ApiResponseBody<P, M, S>>,
  status: S = 200 as S,
) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
}

export interface ApiErrorEnvelope {
  error: {
    code: string
    message: string
    reason?: string
  }
}

export function fulfillApiError(
  route: Route,
  status: number,
  code: string,
  message: string,
  reason?: string,
) {
  const payload: ApiErrorEnvelope = {
    error: reason ? { code, message, reason } : { code, message },
  }
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(payload),
  })
}

export type { components, paths }
