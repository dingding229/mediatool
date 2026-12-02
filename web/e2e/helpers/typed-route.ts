import { expect, type Page, type Route } from '@playwright/test'
import type { components, paths } from '../../src/api/generated/schema'

export const ADMIN_USER = process.env.E2E_ADMIN_USERNAME || 'e2e_admin'
export const ADMIN_PASS = process.env.E2E_ADMIN_PASSWORD || 'e2e_password_1234'
export const INIT_TOKEN = process.env.E2E_ADMIN_INITIALIZATION_TOKEN || ''

export async function ensureLoggedIn(page: Page) {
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
