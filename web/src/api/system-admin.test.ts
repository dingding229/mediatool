import { describe, expect, it } from 'vitest'
import { describeRestoreState } from './ops'
import { formatPluginInstanceLabel } from './plugins'

describe('Batch 5 system helpers', () => {
  it('maps restore states including compensation and unknown reconciliation', () => {
    expect(describeRestoreState('succeeded')).toEqual({ label: '已完成', variant: 'success' })
    expect(describeRestoreState('compensated')).toEqual({ label: '已补偿回滚', variant: 'warning' })
    expect(describeRestoreState('failed')).toEqual({ label: '恢复失败', variant: 'destructive' })
    expect(describeRestoreState('unknown')).toEqual({ label: '状态待核对', variant: 'warning' })
    expect(describeRestoreState('')).toEqual({ label: '未执行', variant: 'secondary' })
  })

  it('distinguishes multi-instance plugins with displayName or short ID (S1-21)', () => {
    expect(
      formatPluginInstanceLabel({
        id: 'inst-abcdef1234',
        displayName: '主力签到实例',
        pluginId: 'site-checkin',
        metadata: { name: '站点签到' } as never,
      }),
    ).toBe('主力签到实例')

    expect(
      formatPluginInstanceLabel({
        id: 'abcdef123456',
        displayName: '',
        pluginId: 'hello-go',
        metadata: { name: 'Hello Go' } as never,
      }),
    ).toBe('Hello Go · #abcdef')
  })
})
