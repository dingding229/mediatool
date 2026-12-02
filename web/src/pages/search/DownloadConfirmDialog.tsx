import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { CheckCircle2, Film, Search } from 'lucide-react'
import { createDownloadTask, formatDownloadTmdbLabel } from '@/api/downloads'
import { queryKeys } from '@/api/query-client'
import { searchTmdbMedia, type MetadataItem, type SearchResource } from '@/api/search'
import { AsyncActionButton } from '@/components/common/AsyncActionButton'
import { ErrorState } from '@/components/common/StateViews'
import { Badge } from '@/components/ui/badge'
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
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from '@/components/ui/sonner'

export interface DownloadConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  runId: string
  resource: SearchResource | null
  initialMedia: MetadataItem | null
  defaultKeyword: string
}

export function DownloadConfirmDialog({
  open,
  onOpenChange,
  runId,
  resource,
  initialMedia,
  defaultKeyword,
}: DownloadConfirmDialogProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [chosen, setChosen] = useState<MetadataItem | null>(initialMedia)
  const [editingIdentity, setEditingIdentity] = useState(!initialMedia)
  const [query, setQuery] = useState(defaultKeyword)
  const [mediaType, setMediaType] = useState<'auto' | 'movie' | 'series'>('auto')
  const [candidates, setCandidates] = useState<MetadataItem[]>([])
  const [confirmYearMismatch, setConfirmYearMismatch] = useState(false)
  const [createdTaskId, setCreatedTaskId] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setChosen(initialMedia)
      setEditingIdentity(!initialMedia)
      setQuery(initialMedia?.title || defaultKeyword)
      setMediaType(
        initialMedia?.mediaType === 'movie' || initialMedia?.mediaType === 'series'
          ? initialMedia.mediaType
          : 'auto',
      )
      setCandidates([])
      setConfirmYearMismatch(false)
      setCreatedTaskId(null)
    }
  }, [open, initialMedia, defaultKeyword, resource?.id])

  const lookupMutation = useMutation({
    mutationFn: () => searchTmdbMedia({ q: query.trim(), mediaType }),
    onSuccess: (res) => {
      setCandidates(res.items)
    },
  })

  const submitMutation = useMutation({
    mutationFn: () => {
      if (!resource || !chosen) {
        throw new Error('请先确认要下载的媒体身份')
      }
      return createDownloadTask({
        searchRunId: runId,
        resourceId: resource.id,
        tmdbId: chosen.id,
        mediaType: chosen.mediaType,
        confirmYearMismatch,
        correctMediaIdentity: Boolean(initialMedia && (initialMedia.id !== chosen.id || initialMedia.mediaType !== chosen.mediaType)),
      })
    },
    onSuccess: (res) => {
      setCreatedTaskId(res.id)
      void queryClient.invalidateQueries({ queryKey: ['downloads'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.summary })
      toast.success('下载任务已提交至下载器')
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[640px]">
        <DialogHeader>
          <DialogTitle>确认媒体身份与下载</DialogTitle>
          <DialogDescription>
            下载后保留原文件做种，上传与入库另行核对；含 H&amp;R 要求的资源请确保满足站点做种时长。
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {resource && (
            <div className="rounded-xl border border-border bg-secondary/50 p-3.5 text-xs">
              <div className="font-semibold text-foreground break-words">{resource.title}</div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-muted-foreground">
                <Badge variant="outline">{resource.siteName}</Badge>
                <span className="tabular-nums">做种 {resource.seeders}</span>
                {resource.downloadFactor === 0 && <Badge variant="success">免费</Badge>}
              </div>
            </div>
          )}

          {chosen && !editingIdentity ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-[var(--accent-soft)] p-3.5">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Film className="h-4 w-4 text-primary" />
                  <span className="text-sm font-semibold text-foreground">{chosen.title}</span>
                  <Badge variant="secondary">{chosen.mediaType === 'series' ? '剧集' : '电影'}</Badge>
                  {chosen.year && <span className="text-xs text-muted-foreground tabular-nums">{chosen.year}</span>}
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {formatDownloadTmdbLabel(chosen)}
                  </Badge>
                </div>
                {chosen.originalTitle && chosen.originalTitle !== chosen.title && (
                  <div className="text-xs text-muted-foreground">{chosen.originalTitle}</div>
                )}
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={submitMutation.isPending || Boolean(createdTaskId)}
                onClick={() => setEditingIdentity(true)}
              >
                更正媒体身份
              </Button>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-border p-3.5">
              <div className="text-xs font-medium text-muted-foreground">检索并选择准确的 TMDB 作品身份</div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Select value={mediaType} onValueChange={(v) => setMediaType(v as 'auto' | 'movie' | 'series')}>
                  <SelectTrigger aria-label="下载媒体类型" className="sm:w-28">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">自动识别</SelectItem>
                    <SelectItem value="movie">电影</SelectItem>
                    <SelectItem value="series">剧集</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  aria-label="TMDB 关键词"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="输入电影或剧集名称"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && query.trim()) {
                      e.preventDefault()
                      lookupMutation.mutate()
                    }
                  }}
                />
                <AsyncActionButton
                  type="button"
                  size="sm"
                  variant="outline"
                  pending={lookupMutation.isPending}
                  pendingLabel="查询中..."
                  disabled={!query.trim()}
                  onClick={() => lookupMutation.mutate()}
                >
                  <Search className="h-3.5 w-3.5" />
                  查询 TMDB
                </AsyncActionButton>
              </div>
              {lookupMutation.error && <ErrorState title="TMDB 查询失败" error={lookupMutation.error} />}
              {candidates.length > 0 && (
                <div className="grid max-h-48 grid-cols-1 gap-2 overflow-y-auto">
                  {candidates.map((item) => {
                    const active = chosen?.id === item.id && chosen?.mediaType === item.mediaType
                    return (
                      <button
                        key={`${item.mediaType}-${item.id}`}
                        type="button"
                        onClick={() => {
                          setChosen(item)
                          setEditingIdentity(false)
                        }}
                        className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                          active
                            ? 'border-primary bg-[var(--accent-soft)]'
                            : 'border-border hover:bg-secondary/60'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-foreground">{item.title}</div>
                          <div className="text-muted-foreground">
                            {[item.mediaType === 'series' ? '剧集' : '电影', item.year || '年份未知', formatDownloadTmdbLabel(item)].join(' · ')}
                          </div>
                        </div>
                        <Badge variant="outline">选择</Badge>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={confirmYearMismatch}
              onChange={(e) => setConfirmYearMismatch(e.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary"
            />
            <span>若资源年份与 TMDB 剧集/电影年份存在差异，仍确认继续投递</span>
          </label>

          {submitMutation.error && <ErrorState title="创建下载任务失败" error={submitMutation.error} />}

          {createdTaskId && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-300">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>下载任务已创建，可在下载列表查看实时进度。</span>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  onOpenChange(false)
                  void navigate({ to: '/downloads', search: { tab: 'tasks' } as never })
                }}
              >
                前往下载任务
              </Button>
            </div>
          )}
        </DialogBody>

        <DialogFooter>
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            {createdTaskId ? '关闭' : '取消'}
          </Button>
          {!createdTaskId && (
            <AsyncActionButton
              type="button"
              size="sm"
              pending={submitMutation.isPending}
              pendingLabel="提交中..."
              disabled={!chosen || !resource}
              onClick={() => submitMutation.mutate()}
            >
              创建下载任务
            </AsyncActionButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
