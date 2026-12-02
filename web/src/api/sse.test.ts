import { afterEach, describe, expect, it, vi } from 'vitest'
import { subscribeJobEvents } from './sse'
import { SESSION_EXPIRED_EVENT } from './client'

function makeStreamResponse(chunks: string[], status = 200) {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c))
      controller.close()
    },
  })
  return new Response(stream, { status, headers: { 'Content-Type': 'text/event-stream' } })
}

describe('subscribeJobEvents SSE', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('parses tick events, tracks Last-Event-ID, and sends Last-Event-ID on reconnect', async () => {
    vi.useFakeTimers()
    const ticks: Array<{ id?: string; data: string }> = []
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(makeStreamResponse(['event: tick\nid: 42\nretry: 1000\ndata: {}\n\n']))
      .mockResolvedValueOnce(makeStreamResponse(['event: tick\nid: 43\ndata: {"ok":true}\n\n']))

    const sub = subscribeJobEvents({
      onTick: (ev) => ticks.push(ev),
      baseRetryMs: 500,
    })

    await vi.advanceTimersByTimeAsync(10)
    expect(ticks).toEqual([{ id: '42', data: '{}' }])
    expect(sub.getLastEventId()).toBe('42')

    await vi.advanceTimersByTimeAsync(1200)
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    const secondHeaders = new Headers(fetchSpy.mock.calls[1]![1]?.headers)
    expect(secondHeaders.get('Last-Event-ID')).toBe('42')
    expect(ticks[1]).toEqual({ id: '43', data: '{"ok":true}' })

    sub.close()
  })

  it('emits session-expired on 401 and stops reconnecting', async () => {
    const onExpired = vi.fn()
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 401 }))

    const sub = subscribeJobEvents({ onTick: vi.fn() })
    await Promise.resolve()
    await Promise.resolve()
    expect(onExpired).toHaveBeenCalledTimes(1)
    sub.close()
    window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
  })
})
