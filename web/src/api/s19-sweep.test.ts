import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/sonner'
import { retryStrmRepair } from './files'
import { deleteAssetSubtitle } from './library'
import { createAppQueryClient } from './query-client'
import { changeAdminPassword } from './settings'

describe('S19 contract fixes', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('changeAdminPassword sends confirmPassword to /api/v1/auth/password', async () => {
    let capturedBody: Record<string, unknown> | null = null
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}'))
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
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}'))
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
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}'))
      return new Response(JSON.stringify({ data: { id: 'batch-1', digest: 'a'.repeat(64) } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const digest = 'a'.repeat(64)
    await retryStrmRepair('batch-1', digest)
    expect(capturedBody).toEqual({ confirm: true, digest })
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
