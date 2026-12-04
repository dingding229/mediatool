import {
  splitTrendSegments,
  type NormalizedTrendRow,
  type TrendMetricKey,
} from '@/api/ops'

interface TrendLineChartProps {
  title: string
  unit: string
  metric: TrendMetricKey
  rows: NormalizedTrendRow[]
  gapMs: number
}

function formatMetricValue(v: number, unit: string): string {
  const num = Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, '')
  return unit ? `${num} ${unit}` : num
}

export function TrendLineChart({ title, unit, metric, rows, gapMs }: TrendLineChartProps) {
  const segments = splitTrendSegments(rows, metric, gapMs)
  const points = segments.flat()
  const latest = points.length > 0 ? points[points.length - 1] : null
  const minVal = points.length > 0 ? Math.min(...points.map((p) => p.value)) : 0
  const maxVal = points.length > 0 ? Math.max(...points.map((p) => p.value)) : 1
  const minTs = points.length > 0 ? Math.min(...points.map((p) => p.ts)) : 0
  const maxTs = points.length > 0 ? Math.max(...points.map((p) => p.ts)) : 1

  const W = 520
  const H = 128
  const padX = 12
  const padY = 14
  const spanTs = Math.max(1, maxTs - minTs)
  const spanVal = Math.max(1e-6, maxVal - minVal)

  const toX = (ts: number) =>
    points.length === 1 ? W / 2 : padX + ((ts - minTs) / spanTs) * (W - padX * 2)
  const toY = (v: number) =>
    maxVal === minVal ? H / 2 : H - padY - ((v - minVal) / spanVal) * (H - padY * 2)

  return (
    <div
      data-testid={`trend-chart-${metric}`}
      className="rounded-xl border border-border bg-card p-3.5 space-y-2"
    >
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-xs font-semibold text-foreground">{title}</div>
        <div className="text-xs font-mono font-semibold text-primary tabular-nums">
          {latest ? formatMetricValue(latest.value, unit) : '暂无采样'}
        </div>
      </div>

      {points.length === 0 ? (
        <div className="flex h-[128px] items-center justify-center rounded-lg bg-secondary/30 text-xs text-muted-foreground">
          所选时间窗口内暂无有效采样（缺失采样不补零）
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-[128px] w-full overflow-visible"
          role="img"
          aria-label={`${title} 趋势折线图`}
        >
          <line
            x1={padX}
            y1={padY}
            x2={W - padX}
            y2={padY}
            stroke="currentColor"
            className="text-border"
            strokeDasharray="3 3"
          />
          <line
            x1={padX}
            y1={H - padY}
            x2={W - padX}
            y2={H - padY}
            stroke="currentColor"
            className="text-border"
            strokeDasharray="3 3"
          />
          {segments.map((seg, si) => {
            if (seg.length === 1) return null
            const d = seg
              .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${toX(pt.ts).toFixed(1)},${toY(pt.value).toFixed(1)}`)
              .join(' ')
            return (
              <path
                key={si}
                d={d}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-primary"
              />
            )
          })}
          {points.map((pt, i) => (
            <circle
              key={`${pt.ts}-${i}`}
              data-testid="trend-point"
              cx={toX(pt.ts)}
              cy={toY(pt.value)}
              r={points.length > 60 ? 1.8 : 2.8}
              className="fill-primary"
            >
              <title>{`${new Date(pt.ts).toLocaleString('zh-CN')} · ${formatMetricValue(pt.value, unit)}`}</title>
            </circle>
          ))}
        </svg>
      )}

      <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
        <span>
          最小 {points.length > 0 ? formatMetricValue(minVal, unit) : '—'} · 最大{' '}
          {points.length > 0 ? formatMetricValue(maxVal, unit) : '—'}
        </span>
        <span>{points.length} 个采样点</span>
      </div>
    </div>
  )
}
