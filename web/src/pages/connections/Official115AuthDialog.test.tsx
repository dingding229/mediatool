import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Official115AuthDialog } from './Official115AuthDialog'

describe('Official115AuthDialog polling state machine (S1-13)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('polls waiting -> scanned -> authorized and triggers onAuthorized', async () => {
    vi.useFakeTimers()
    const onAuthorized = vi.fn()
    const onOpenChange = vi.fn()

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              sessionId: 'sess-1',
              state: 'waiting',
              qrCodeImage: 'data:image/png;base64,AAA',
              expiresAt: '2026-12-02T12:00:00Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { sessionId: 'sess-1', state: 'scanned', expiresAt: '2026-12-02T12:00:00Z' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { sessionId: 'sess-1', state: 'authorized', expiresAt: '2026-12-02T12:00:00Z' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )

    render(
      <Official115AuthDialog
        open
        onOpenChange={onOpenChange}
        integrationId="int-115"
        onAuthorized={onAuthorized}
      />,
    )

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByAltText('115 官方扫码授权二维码')).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600)
    })
    expect(screen.getByText('已扫码，请在 115 App 中点击确认授权')).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600)
    })
    expect(onAuthorized).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '完成并关闭' })).toBeInTheDocument()
    expect(fetchSpy).toHaveBeenCalledTimes(3)
  })

  it('stops polling when QR expires and shows regeneration guidance', async () => {
    vi.useFakeTimers()
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              sessionId: 'sess-2',
              state: 'waiting',
              qrCodeImage: 'data:image/png;base64,BBB',
              expiresAt: '2026-12-02T12:00:00Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { sessionId: 'sess-2', state: 'expired', expiresAt: '2026-12-02T12:00:00Z' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )

    render(
      <Official115AuthDialog
        open
        onOpenChange={vi.fn()}
        integrationId="int-115"
        onAuthorized={vi.fn()}
      />,
    )

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600)
    })
    expect(screen.getAllByText('二维码已过期，请点击重新生成').length).toBeGreaterThan(0)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })
})
