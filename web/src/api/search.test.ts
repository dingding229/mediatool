import { afterEach, describe, expect, it, vi } from 'vitest'
import { APIError } from './client'
import { classifySearchSubmitError, startSearchRun } from './search'

describe('Search API & submit state machine (S1-05 / S1-15)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('classifies 5xx and network errors as unknownOutcome without locking submission', () => {
    const serverErr = classifySearchSubmitError(new APIError(502, 'bad_gateway', 'gateway error'))
    expect(serverErr.unknownOutcome).toBe(true)
    expect(serverErr.title).toBe('请求结果未知')

    const networkErr = classifySearchSubmitError(new TypeError('Failed to fetch'))
    expect(networkErr.unknownOutcome).toBe(true)
    expect(networkErr.title).toBe('请求结果未知')

    const clientErr = classifySearchSubmitError(new APIError(400, 'invalid_query', '关键词不能为空'))
    expect(clientErr.unknownOutcome).toBe(false)
    expect(clientErr.title).toBe('搜索请求未受理')
    expect(clientErr.description).toBe('关键词不能为空')
  })

  it('submits repeated search requests cleanly with accountIds: [] via openapiClient', async () => {
    let call = 0
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      call += 1
      return new Response(
        JSON.stringify({ data: { id: `run-${call}`, cached: false } }),
        { status: 202, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const first = await startSearchRun({ accountIds: [], keyword: '沙丘', refresh: false })
    const second = await startSearchRun({ accountIds: [], keyword: '沙丘', refresh: true })
    expect(first.id).toBe('run-1')
    expect(second.id).toBe('run-2')
    expect(fetchSpy).toHaveBeenCalledTimes(2)

    const body1 = await (fetchSpy.mock.calls[0]![0] as Request).json()
    const body2 = await (fetchSpy.mock.calls[1]![0] as Request).json()
    expect(body1.accountIds).toEqual([])
    expect(body2.accountIds).toEqual([])
    expect(body2.refresh).toBe(true)
  })
})
