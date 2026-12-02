import { useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Clock } from 'lucide-react'
import { previewCron, type CronPreviewResult, type CronPurpose } from '@/api/subscriptions'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export type CronPresetMode = 'every15m' | 'every30m' | 'hourly' | 'daily' | 'custom'

export interface CronScheduleFieldProps {
  label: string
  value: string
  purpose?: CronPurpose
  onChange: (expression: string) => void
  onValidityChange?: (valid: boolean) => void
}

export function detectPresetMode(expr: string): { mode: CronPresetMode; time: string } {
  const trimmed = expr.trim()
  if (trimmed === '*/15 * * * *') return { mode: 'every15m', time: '09:00' }
  if (trimmed === '*/30 * * * *') return { mode: 'every30m', time: '09:00' }
  if (trimmed === '0 * * * *') return { mode: 'hourly', time: '09:00' }
  const dailyMatch = trimmed.match(/^(\d{1,2})\s+(\d{1,2})\s+\*\s+\*\s+\*$/)
  if (dailyMatch) {
    const mm = Number(dailyMatch[1])
    const hh = Number(dailyMatch[2])
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return {
        mode: 'daily',
        time: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
      }
    }
  }
  return { mode: 'custom', time: '09:00' }
}

export function buildDailyCron(hhmm: string): string | null {
  const match = hhmm.trim().match(/^(\d{2}):(\d{2})$/)
  if (!match) return null
  const hh = Number(match[1])
  const mm = Number(match[2])
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null
  return `${mm} ${hh} * * *`
}

export function CronScheduleField({
  label,
  value,
  purpose = 'subscription',
  onChange,
  onValidityChange,
}: CronScheduleFieldProps) {
  const detected = detectPresetMode(value)
  const [mode, setMode] = useState<CronPresetMode>(detected.mode)
  const [dailyTime, setDailyTime] = useState(detected.time)
  const [validating, setValidating] = useState(false)
  const [preview, setPreview] = useState<CronPreviewResult | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const seqRef = useRef(0)

  useEffect(() => {
    const next = detectPresetMode(value)
    if (mode !== 'custom' && next.mode !== mode) {
      setMode(next.mode)
    }
    if (next.mode === 'daily') {
      setDailyTime(next.time)
    }
  }, [value])

  useEffect(() => {
    const expr = value.trim()
    const seq = ++seqRef.current
    if (!expr) {
      setValidating(false)
      setPreview(null)
      setErrorMsg('请输入 Cron 表达式')
      onValidityChange?.(false)
      return
    }
    setValidating(true)
    setErrorMsg(null)
    onValidityChange?.(false)

    const timer = setTimeout(() => {
      void previewCron(expr, purpose)
        .then((res) => {
          if (seq !== seqRef.current) return
          setPreview(res)
          setValidating(false)
          const valid = !res.exhausted && (res.next?.length ?? 0) > 0
          onValidityChange?.(valid)
        })
        .catch((err) => {
          if (seq !== seqRef.current) return
          setPreview(null)
          setValidating(false)
          setErrorMsg(err instanceof Error ? err.message : 'Cron 表达式校验失败')
          onValidityChange?.(false)
        })
    }, 150)

    return () => clearTimeout(timer)
  }, [value, purpose])

  const handleModeChange = (nextMode: CronPresetMode) => {
    setMode(nextMode)
    if (nextMode === 'every15m') onChange('*/15 * * * *')
    else if (nextMode === 'every30m') onChange('*/30 * * * *')
    else if (nextMode === 'hourly') onChange('0 * * * *')
    else if (nextMode === 'daily') {
      onChange(buildDailyCron(dailyTime) ?? '0 9 * * *')
    }
  }

  const handleTimeChange = (nextTime: string) => {
    setDailyTime(nextTime)
    const built = buildDailyCron(nextTime)
    if (built) {
      onChange(built)
    } else {
      setErrorMsg('请输入有效时间（HH:mm）')
      onValidityChange?.(false)
    }
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-border bg-secondary/35 p-3.5">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">{label}预设</label>
          <Select value={mode} onValueChange={(v) => handleModeChange(v as CronPresetMode)}>
            <SelectTrigger aria-label={`${label}预设`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="every15m">每 15 分钟</SelectItem>
              <SelectItem value="every30m">每 30 分钟</SelectItem>
              <SelectItem value="hourly">每小时</SelectItem>
              <SelectItem value="daily">每天某个时刻</SelectItem>
              <SelectItem value="custom">自定义</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {mode === 'daily' && (
          <div className="space-y-1">
            <label htmlFor={`cron-time-${label}`} className="text-xs font-medium text-muted-foreground">
              {label}执行时刻
            </label>
            <Input
              id={`cron-time-${label}`}
              aria-label={`${label}执行时刻`}
              value={dailyTime}
              onChange={(e) => handleTimeChange(e.target.value)}
              placeholder="HH:mm，如 10:35"
              className="font-mono tabular-nums"
            />
          </div>
        )}

        {mode === 'custom' && (
          <div className="space-y-1">
            <label htmlFor={`cron-custom-${label}`} className="text-xs font-medium text-muted-foreground">
              {label}自定义 Cron
            </label>
            <Input
              id={`cron-custom-${label}`}
              aria-label={`${label}自定义 Cron`}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder="如 */30 * * * *"
              className="font-mono tabular-nums"
            />
          </div>
        )}
      </div>

      <div className="min-h-[24px] text-xs">
        {validating ? (
          <div role="status" className="inline-flex items-center gap-1.5 text-muted-foreground">
            <Clock className="h-3.5 w-3.5 animate-pulse" />
            <span>正在校验调度表达式...</span>
          </div>
        ) : errorMsg ? (
          <div role="alert" className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        ) : preview?.exhausted || (preview && (!preview.next || preview.next.length === 0)) ? (
          <div role="status" className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>计划已结束（未来无可执行时间）</span>
          </div>
        ) : preview?.next?.[0] ? (
          <div role="status" className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span className="tabular-nums">
              下次执行时间：{new Date(preview.next[0]).toLocaleString('zh-CN')}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  )
}
