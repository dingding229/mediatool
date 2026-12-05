import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/sonner'
import { retryStrmRepair } from './files'
import { deleteAssetSubtitle } from './library'
import { controlTask, getTaskControlStatus } from './ops'
import { createAppQueryClient } from './query-client'
import { changeAdminPassword } from './settings'
import { buildPtSiteAccountPayload } from './sites'

async function readFetchJson(input: RequestInfo | URL, init?: RequestInit): Promise<Record<string, unknown>> {
  if (input instanceof Request) {
    return (await input.clone().json()) as Record<string, unknown>
  }
  return JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
}

describe('S19 contract fixes', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('buildPtSiteAccountPayload places definitionId in settings and rssUrl in secrets', () => {
    const payload = buildPtSiteAccountPayload({
      siteId: 'springsunday',
      name: 'SSD',
      enabled: true,
      userAgent: 'UA/1',
      cookie: 'c=1',
      rssUrl: 'https://rss.example/feed',
    })
    expect(payload.settings).toEqual({ definitionId: 'springsunday', userAgent: 'UA/1' })
    expect(payload.secrets).toEqual({ cookie: 'c=1', rssUrl: 'https://rss.example/feed' })
    expect('siteId' in payload.settings).toBe(false)
    expect('rssUrl' in payload.settings).toBe(false)
  })

  it('changeAdminPassword sends confirmPassword to /api/v1/auth/password', async () => {
    let capturedBody: Record<string, unknown> | null = null
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      capturedBody = await readFetchJson(input, init)
      return new Response(JSON.stringify({ data: { ok: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    await changeAdminPassword({
      currentPassword: 'old-password',
      newPassword: 'new-password-123',
      confirmPassword: 'new-password-123',
    })
    expect(capturedBody).toEqual({
      currentPassword: 'old-password',
      newPassword: 'new-password-123',
      confirmPassword: 'new-password-123',
    })
  })

  it('deleteAssetSubtitle sends confirm and revision >= 1', async () => {
    let capturedBody: Record<string, unknown> | null = null
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      capturedBody = await readFetchJson(input, init)
      return new Response(JSON.stringify({ data: { deleted: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    await deleteAssetSubtitle('asset-1', 'sub-1', 3)
    expect(capturedBody).toEqual({ confirm: true, revision: 3 })
  })

  it('retryStrmRepair sends confirm and digest', async () => {
    let capturedBody: Record<string, unknown> | null = null
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      capturedBody = await readFetchJson(input, init)
      return new Response(JSON.stringify({ data: { id: 'batch-1', digest: 'a'.repeat(64) } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const digest = 'a'.repeat(64)
    await retryStrmRepair('batch-1', digest)
    expect(capturedBody).toEqual({ confirm: true, digest })
  })

  it('getTaskControlStatus and controlTask use optimistic revision without hardcoding', async () => {
    let capturedBody: Record<string, unknown> | null = null
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const req = input instanceof Request ? input : new Request(String(input), init)
      if (req.method === 'GET') {
        return new Response(JSON.stringify({ data: { id: 'job-1', state: 'failed', revision: 7 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      capturedBody = await readFetchJson(input, init)
      return new Response(JSON.stringify({ data: { id: 'job-1', state: 'pending', revision: 8, queued: true } }), {
        status: 202,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const st = await getTaskControlStatus('jobs', 'job-1')
    expect(st.revision).toBe(7)
    await controlTask('jobs', 'job-1', 'retry', st.revision)
    expect(capturedBody).toEqual({ confirm: true, revision: 7 })
  })

  it('global MutationCache fallback toasts errors only when mutation has no custom onError', async () => {
    const errorSpy = vi.spyOn(toast, 'error').mockImplementation(() => '')
    const qc = createAppQueryClient()

    const m1 = qc.getMutationCache().build(qc, {
      mutationFn: async () => {
        throw new Error('后端返回中文失败原因')
      },
    })
    await expect(m1.execute(undefined)).rejects.toThrow('后端返回中文失败原因')
    expect(errorSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy).toHaveBeenCalledWith('后端返回中文失败原因')

    errorSpy.mockClear()
    const customOnError = vi.fn()
    const m2 = qc.getMutationCache().build(qc, {
      mutationFn: async () => {
        throw new Error('自定义处理的错误')
      },
      onError: customOnError,
    })
    await expect(m2.execute(undefined)).rejects.toThrow('自定义处理的错误')
    expect(customOnError).toHaveBeenCalledTimes(1)
    expect(errorSpy).not.toHaveBeenCalled()
  })
})
