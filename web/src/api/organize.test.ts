import { afterEach, describe, expect, it, vi } from 'vitest'
import { APIError } from './client'
import { classifyScanSubmitError, startLibraryScan } from './organize'

describe('Organize ScanPanel mutation error state machine (S1-04)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('classifies 5xx, network errors, and missing id receipts as unknownOutcome without locking', () => {
    expect(classifyScanSubmitError(new APIError(500, 'internal', 'boom')).unknownOutcome).toBe(true)
    expect(classifyScanSubmitError(new TypeError('Failed to fetch')).unknownOutcome).toBe(true)
    expect(classifyScanSubmitError(new APIError(400, 'invalid_root', '目录不存在')).unknownOutcome).toBe(false)
  })

  it('throws invalid_response when /api/v1/library/scans returns empty id', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { id: '' } }), {
        status: 202,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    await expect(startLibraryScan('/115/Media')).rejects.toThrow('未收到扫描编号回执')
  })
})
