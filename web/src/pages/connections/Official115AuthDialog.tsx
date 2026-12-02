import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Loader2, QrCode, RefreshCw } from 'lucide-react'
import { cancel115Auth, poll115Auth, start115Auth, type Open115AuthSession } from '@/api/connections'
import { ErrorState } from '@/components/common/StateViews'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

const STATE_LABELS: Record<string, string> = {
  waiting: '请使用 115 App 扫描下方二维码',
  scanned: '已扫码，请在 115 App 中点击确认授权',
  exchanging: '已确认，正在加密保存授权凭据...',
  authorized: '115 官方授权已完成并验证通过',
  expired: '二维码已过期，请点击重新生成',
  cancelled: '已取消本次授权',
  failed: '授权未完成，请重新生成二维码重试',
}

export function use115AuthPolling({
  open,
  integrationId,
  onAuthorized,
  pollIntervalMs = 1500,
}: {
  open: boolean
  integrationId: string
  onAuthorized: () => void
  pollIntervalMs?: number
}) {
  const [session, setSession] = useState<Open115AuthSession | null>(null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const generationRef = useRef(0)
  const sessionRef = useRef<Open115AuthSession | null>(null)
  sessionRef.current = session

  const stopSession = useCallback(() => {
    generationRef.current += 1
    const old = sessionRef.current
    setSession(null)
    setStarting(false)
    setError(null)
    if (old && ['waiting', 'scanned', 'exchanging'].includes(old.state) && integrationId) {
      void cancel115Auth(integrationId, old.sessionId).catch(() => {
        // Best-effort cancel
      })
    }
  }, [integrationId])

  const start = useCallback(async () => {
    if (!integrationId) return
    const gen = ++generationRef.current
    setStarting(true)
    setError(null)
    setSession(null)
    try {
      const next = await start115Auth(integrationId)
      if (gen !== generationRef.current) {
        void cancel115Auth(integrationId, next.sessionId).catch(() => {})
        return
      }
      setSession(next)
    } catch (err) {
      if (gen === generationRef.current) setError(err)
    } finally {
      if (gen === generationRef.current) setStarting(false)
    }
  }, [integrationId])

  useEffect(() => {
    if (open && integrationId) {
      void start()
    } else {
      stopSession()
    }
    return () => {
      stopSession()
    }
  }, [open, integrationId, start, stopSession])

  useEffect(() => {
    if (!open || !integrationId || starting || error || !session) return
    if (!['waiting', 'scanned', 'exchanging'].includes(session.state)) return

    const gen = generationRef.current
    const timer = setInterval(() => {
      void poll115Auth(integrationId, session.sessionId)
        .then((next) => {
          if (gen !== generationRef.current) return
          setSession((prev) => ({
            ...(prev ?? next),
            ...next,
            qrCodeImage: ['waiting', 'scanned'].includes(next.state) ? (next.qrCodeImage ?? prev?.qrCodeImage) : undefined,
          }))
          if (next.state === 'authorized') {
            onAuthorized()
          }
        })
        .catch((err) => {
          if (gen === generationRef.current) setError(err)
        })
    }, pollIntervalMs)

    return () => clearInterval(timer)
  }, [error, integrationId, onAuthorized, open, pollIntervalMs, session, starting])

  return {
    session,
    starting,
    error,
    statusText: session ? (STATE_LABELS[session.state] ?? '等待扫码确认') : starting ? '正在生成 115 官方授权二维码...' : '',
    restart: start,
    stopSession,
  }
}

export function Official115AuthDialog({
  open,
  onOpenChange,
  integrationId,
  onAuthorized,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  integrationId: string
  onAuthorized: () => void
}) {
  const handleAuthorized = useCallback(() => {
    onAuthorized()
  }, [onAuthorized])

  const { session, starting, error, statusText, restart } = use115AuthPolling({
    open,
    integrationId,
    onAuthorized: handleAuthorized,
  })

  const isAuthorized = session?.state === 'authorized'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-primary" />
            115 官方扫码授权
          </DialogTitle>
          <DialogDescription>
            使用您自己申请的 115 开放平台应用授权，授权凭据仅加密保存于本地数据库。
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="flex flex-col items-center space-y-4 text-center">
          {error ? (
            <div className="w-full text-left">
              <ErrorState title="扫码授权请求失败" error={error} onRetry={() => void restart()} />
            </div>
          ) : starting ? (
            <div className="flex h-56 w-56 flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-secondary/50 text-xs text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              <span>正在生成二维码...</span>
            </div>
          ) : isAuthorized ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-6 py-8 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-10 w-10" />
              <div className="text-sm font-semibold">授权成功，已自动刷新网盘状态</div>
              <p className="text-xs opacity-90">您可以立即关闭此窗口继续使用。</p>
            </div>
          ) : session?.qrCodeImage ? (
            <div className="rounded-2xl border border-border bg-white p-3 shadow-xs">
              <img src={session.qrCodeImage} alt="115 官方扫码授权二维码" className="h-52 w-52 object-contain" />
            </div>
          ) : (
            <div className="flex h-48 w-full flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-secondary/35 px-4 text-xs text-muted-foreground">
              <span>{statusText || '请重新生成二维码'}</span>
            </div>
          )}

          {!error && !isAuthorized && statusText && (
            <p role="status" aria-live="polite" className="text-xs font-medium text-foreground">
              {statusText}
            </p>
          )}
        </DialogBody>

        <DialogFooter>
          {isAuthorized ? (
            <Button size="sm" onClick={() => onOpenChange(false)}>
              完成并关闭
            </Button>
          ) : (
            <>
              <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
                关闭
              </Button>
              <Button size="sm" disabled={starting} onClick={() => void restart()}>
                <RefreshCw className="h-3.5 w-3.5" />
                重新生成二维码
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
