import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatNotificationState, listNotificationHistory } from './connections'

describe('S21 read-API contract fixes', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('S21-02: parses flat backend notification deliveryId, telegramState and deliveryError', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            items: [
              {
                id: 'msg-1',
                title: '下载完成通知',
                body: '测试通知正文',
                deliveryId: 'del-99',
                telegramState: 'failed',
                deliveryError: 'telegram timeout',
                createdAt: '2026-12-05T10:00:00Z',
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const rows = await listNotificationHistory(1, 25)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: 'msg-1',
      deliveryId: 'del-99',
      state: 'failed',
      error: 'telegram timeout',
    })
    expect(formatNotificationState('failed')).toBe('投递失败')
    expect(formatNotificationState('sent')).toBe('已发送')
    expect(formatNotificationState('not_configured')).toBe('未配置通知渠道')
  })
})
