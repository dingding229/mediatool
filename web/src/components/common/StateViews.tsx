import type React from 'react'
import { useState } from 'react'
import { AlertCircle, ChevronDown, ChevronUp, Inbox, RefreshCw } from 'lucide-react'
import { formatApiError } from '@/api/client'
import { isRawTechnicalMessage, splitConnectErrorDisplay } from '@/api/connections'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

export function LoadingSkeleton({ rows = 5, cards = 4 }: { rows?: number; cards?: number }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="页面加载中">
      {cards > 0 && (
        <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
          {Array.from({ length: cards }).map((_, idx) => (
            <Card key={idx}>
              <CardContent className="space-y-2.5 p-4 sm:p-5">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-7 w-20" />
                <Skeleton className="h-3 w-32" />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <Card>
        <CardContent className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-8 w-52" />
            <Skeleton className="h-8 w-24" />
          </div>
          <div className="divide-y divide-border rounded-xl border border-border">
            {Array.from({ length: rows }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-4 px-4 py-3.5">
                <div className="space-y-1.5">
                  <Skeleton className="h-3.5 w-44" />
                  <Skeleton className="h-3 w-28" />
                </div>
                <Skeleton className="h-6 w-16 rounded-full" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
}: {
  icon?: React.ComponentType<{ className?: string }>
  title: string
  description: string
  actionLabel?: string
  onAction?: () => void
  secondaryLabel?: string
  onSecondary?: () => void
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center justify-center px-6 py-14 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-secondary/70 text-muted-foreground">
          <Icon className="h-6 w-6" />
        </div>
        <h3 className="mt-4 text-[15px] font-semibold text-foreground">{title}</h3>
        <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-muted-foreground">{description}</p>
        {(actionLabel || secondaryLabel) && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {actionLabel && (
              <Button size="sm" onClick={onAction}>
                {actionLabel}
              </Button>
            )}
            {secondaryLabel && (
              <Button size="sm" variant="outline" onClick={onSecondary}>
                {secondaryLabel}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export function ErrorState({
  title = '加载失败',
  error,
  onRetry,
}: {
  title?: string
  error: unknown
  onRetry?: () => void
}) {
  const [showDiag, setShowDiag] = useState(false)
  const parsed = formatApiError(error)
  const rawIsTechnical = isRawTechnicalMessage(parsed.message)
  const split = rawIsTechnical
    ? splitConnectErrorDisplay({
        reason: parsed.reason,
        message: parsed.message,
        code: parsed.code,
        requestId: parsed.requestId,
      })
    : null
  const primaryMessage = split ? `${split.title}。${split.suggestion}` : parsed.message
  const hasDiag = Boolean(parsed.status || parsed.code || parsed.reason || parsed.requestId || rawIsTechnical)

  return (
    <Card className="border-rose-500/30 bg-rose-500/[0.04]">
      <CardContent className="p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-500/12 text-rose-600 dark:text-rose-400">
              <AlertCircle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
              <p className="text-[13px] leading-relaxed text-rose-700 dark:text-rose-300">{primaryMessage}</p>
              {hasDiag && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowDiag((v) => !v)}
                    className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {showDiag ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    {showDiag ? '收起诊断信息' : '诊断信息'}
                  </button>
                  {showDiag && (
                    <div className="mt-2 space-y-0.5 rounded-lg border border-border bg-card px-3 py-2 font-mono text-xs text-muted-foreground break-all">
                      {parsed.status !== undefined && <div>HTTP 状态码：{parsed.status}</div>}
                      {parsed.code && <div>错误代码：{parsed.code}</div>}
                      {parsed.reason && <div>详细原因：{parsed.reason}</div>}
                      {parsed.requestId && <div>请求编号：{parsed.requestId}</div>}
                      {rawIsTechnical && parsed.message && <div>原始信息：{parsed.message}</div>}
                      {parsed.retryAfterSeconds !== undefined && (
                        <div>建议等待：{parsed.retryAfterSeconds} 秒</div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          {onRetry && (
            <Button size="sm" variant="outline" onClick={onRetry} className="shrink-0">
              <RefreshCw className="h-3.5 w-3.5" />
              重试
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
