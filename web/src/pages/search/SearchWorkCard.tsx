import { useState } from 'react'
import { ChevronDown, ChevronUp, Film } from 'lucide-react'
import { formatDownloadTmdbLabel } from '@/api/downloads'
import type { MetadataItem } from '@/api/search'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

export function buildTmdbPosterSrc(posterPath?: string | null): string | null {
  const trimmed = (posterPath ?? '').trim()
  if (!trimmed) return null
  if (trimmed.startsWith('/api/v1/media/tmdb/image')) return trimmed
  if (!trimmed.startsWith('/')) return null
  return `/api/v1/media/tmdb/image?path=${encodeURIComponent(trimmed)}`
}

export interface SearchWorkCardProps {
  media: MetadataItem | null
  onEditIdentity: () => void
}

export function SearchWorkCard({ media, onEditIdentity }: SearchWorkCardProps) {
  const [posterFailed, setPosterFailed] = useState(false)
  const [overviewExpanded, setOverviewExpanded] = useState(false)

  const posterSrc = media && !posterFailed ? buildTmdbPosterSrc(media.posterPath) : null
  const overview = (media?.overview ?? '').trim()
  const canToggleOverview = overview.length > 90

  return (
    <Card className="border-amber-500/20 bg-[var(--accent-soft)]" data-testid="search-work-card">
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          {media ? (
            <div
              className="relative h-28 w-[76px] shrink-0 overflow-hidden rounded-lg border border-border/70 bg-secondary/70"
              data-testid="search-work-poster"
            >
              {posterSrc ? (
                <img
                  src={posterSrc}
                  alt={`${media.title} 海报`}
                  className="h-full w-full object-cover"
                  loading="lazy"
                  onError={() => setPosterFailed(true)}
                />
              ) : (
                <div
                  className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground"
                  aria-label="暂无海报占位"
                >
                  <Film className="h-5 w-5 opacity-70" />
                  <span className="text-[10px]">暂无海报</span>
                </div>
              )}
            </div>
          ) : (
            <Film className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          )}

          <div className="min-w-0 flex-1 space-y-1 text-xs">
            {media ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">{media.title}</span>
                  <Badge variant="secondary">{media.mediaType === 'series' ? '剧集' : '电影'}</Badge>
                  {media.year && <span className="text-muted-foreground tabular-nums">{media.year}</span>}
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {formatDownloadTmdbLabel(media)}
                  </Badge>
                </div>
                {media.originalTitle && media.originalTitle !== media.title && (
                  <div className="text-[11px] text-muted-foreground">{media.originalTitle}</div>
                )}
                {overview ? (
                  <div className="space-y-1 pt-0.5">
                    <p
                      className={`text-xs leading-relaxed text-muted-foreground ${
                        overviewExpanded ? '' : 'line-clamp-3'
                      }`}
                      data-testid="search-work-overview"
                    >
                      {overview}
                    </p>
                    {canToggleOverview && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                        onClick={() => setOverviewExpanded((v) => !v)}
                      >
                        {overviewExpanded ? (
                          <>
                            收起简介
                            <ChevronUp className="h-3 w-3" />
                          </>
                        ) : (
                          <>
                            展开简介
                            <ChevronDown className="h-3 w-3" />
                          </>
                        )}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="text-muted-foreground">已绑定 TMDB 作品身份，下载时将默认沿用此身份</div>
                )}
              </>
            ) : (
              <>
                <div className="text-sm font-semibold text-foreground">尚未绑定 TMDB 作品身份</div>
                <div className="text-muted-foreground">可先绑定对应作品，或在点击「下载」时于确认弹窗中指定</div>
              </>
            )}
          </div>
        </div>

        <Button size="sm" variant="outline" className="shrink-0 self-start" onClick={onEditIdentity}>
          {media ? '修正身份' : '绑定 TMDB 身份'}
        </Button>
      </CardContent>
    </Card>
  )
}
