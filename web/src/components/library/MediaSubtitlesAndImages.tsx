import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Image as ImageIcon, Pencil, RotateCcw, Sparkles, Subtitles, Trash2, Upload } from 'lucide-react'
import {
  deleteAssetSubtitle,
  getManagedImageCandidates,
  getManagedImages,
  identifySubtitleFile,
  patchAssetSubtitle,
  patchManagedImage,
  uploadAssetSubtitle,
  uploadManagedImage,
  type ManagedSubtitlesPage,
  type SubtitleEntry,
} from '@/api/library'
import { AsyncActionButton } from '@/components/common/AsyncActionButton'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { ErrorState } from '@/components/common/StateViews'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from '@/components/ui/sonner'

interface MediaSubtitlesAndImagesProps {
  mediaId: string
  subtitlesPage?: ManagedSubtitlesPage
  onRefresh: () => void
}

type ImageKind = 'Primary' | 'Backdrop' | 'Logo'

export function MediaSubtitlesAndImages({
  mediaId,
  subtitlesPage,
  onRefresh,
}: MediaSubtitlesAndImagesProps) {
  const queryClient = useQueryClient()
  const assetId = subtitlesPage?.selectedAssetId || subtitlesPage?.versions?.[0]?.id || ''
  const entries: SubtitleEntry[] = (subtitlesPage?.groups ?? []).flatMap((g) => g.items ?? [])

  // Subtitle upload + detect state
  const [subFile, setSubFile] = useState<File | null>(null)
  const [subUploadId, setSubUploadId] = useState(() => `sub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  const [subEncoding, setSubEncoding] = useState('auto')
  const [subLanguage, setSubLanguage] = useState('')
  const [detectHint, setDetectHint] = useState('')
  const [editingSub, setEditingSub] = useState<SubtitleEntry | null>(null)
  const [editSubLang, setEditSubLang] = useState('')
  const [editSubTitle, setEditSubTitle] = useState('')
  const [editSubDefault, setEditSubDefault] = useState(false)
  const [editSubForced, setEditSubForced] = useState(false)
  const [editSubHidden, setEditSubHidden] = useState(false)
  const [deleteSubTarget, setDeleteSubTarget] = useState<SubtitleEntry | null>(null)

  // Image editor state
  const [imageKind, setImageKind] = useState<ImageKind>('Primary')
  const [showCandidates, setShowCandidates] = useState(false)

  const imagesQuery = useQuery({
    queryKey: ['library', 'images', mediaId],
    queryFn: () => getManagedImages(mediaId),
    enabled: Boolean(mediaId),
  })

  const candidatesQuery = useQuery({
    queryKey: ['library', 'image-candidates', mediaId],
    queryFn: () => getManagedImageCandidates(mediaId),
    enabled: Boolean(mediaId && showCandidates),
  })

  const detectMutation = useMutation({
    mutationFn: () => {
      if (!subFile) throw new Error('请先选择字幕文件')
      return identifySubtitleFile(subFile, subEncoding)
    },
    onSuccess: (res) => {
      if (res.language) setSubLanguage(res.language)
      setDetectHint(`识别结果：${res.label || res.language || '未知'} · 编码 ${res.encoding || 'auto'}`)
      toast.success('字幕语言自动识别完成')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '字幕自动识别失败')
    },
  })

  const uploadSubMutation = useMutation({
    mutationFn: () => {
      if (!assetId) throw new Error('当前媒体缺少物理资产编号，无法上传字幕')
      if (!subFile) throw new Error('请先选择字幕文件')
      return uploadAssetSubtitle(assetId, {
        file: subFile,
        uploadId: subUploadId,
        encoding: subEncoding,
        language: subLanguage,
      })
    },
    onSuccess: () => {
      setSubFile(null)
      setDetectHint('')
      setSubUploadId(`sub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
      onRefresh()
      toast.success('字幕已上传并登记')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '上传字幕失败')
    },
  })

  const saveSubMutation = useMutation({
    mutationFn: () => {
      if (!editingSub) throw new Error('未选择字幕')
      return patchAssetSubtitle(editingSub.assetId || assetId, editingSub.id, {
        language: editSubLang.trim() || editingSub.language,
        languageTags: editingSub.languageTags ?? [],
        title: editSubTitle.trim(),
        default: editSubDefault,
        forced: editSubForced,
        hidden: editSubHidden,
        revision: editingSub.revision,
      })
    },
    onSuccess: () => {
      setEditingSub(null)
      onRefresh()
      toast.success('字幕属性已保存')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '保存字幕属性失败')
    },
  })

  const deleteSubMutation = useMutation({
    mutationFn: (entry: SubtitleEntry) =>
      deleteAssetSubtitle(entry.assetId || assetId, entry.id, entry.revision),
    onSuccess: () => {
      setDeleteSubTarget(null)
      onRefresh()
      toast.success('已删除上传的字幕副本与登记')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '删除字幕失败')
    },
  })

  const imgRecord = imagesQuery.data
  const imgRevision = imgRecord?.revision ?? 0
  const imgTargetKey = imgRecord?.targetKey ?? ''

  const uploadImgMutation = useMutation({
    mutationFn: (file: File) =>
      uploadManagedImage(mediaId, {
        file,
        kind: imageKind,
        targetKey: imgTargetKey,
        revision: imgRevision,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['library', 'images', mediaId] })
      onRefresh()
      toast.success(`${imageKind} 图片已上传并生效`)
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '上传图片失败')
    },
  })

  const patchImgMutation = useMutation({
    mutationFn: (body: { path?: string; reset?: boolean }) =>
      patchManagedImage(mediaId, {
        kind: imageKind,
        targetKey: imgTargetKey,
        revision: imgRevision,
        ...body,
      }),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['library', 'images', mediaId] })
      onRefresh()
      toast.success(vars.reset ? '已恢复默认刮削图片' : '已应用 TMDB 候选图片')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : '更新图片失败')
    },
  })

  const candidatePaths: string[] = (
    imageKind === 'Primary'
      ? (candidatesQuery.data?.Primary ?? [])
      : imageKind === 'Backdrop'
        ? (candidatesQuery.data?.Backdrop ?? [])
        : (candidatesQuery.data?.Logo ?? [])
  ).map((item) => (typeof item === 'string' ? item : item.path))

  return (
    <div className="space-y-4">
      {/* 字幕管理（上传、自动识别、编辑、删除） */}
      <div data-testid="media-subtitles-panel" className="space-y-2.5 rounded-xl border border-border bg-secondary/25 p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-foreground">
            <Subtitles className="h-3.5 w-3.5 text-primary" />
            字幕管理（{entries.length}）
          </div>
          {assetId && <span className="font-mono text-[11px] text-muted-foreground">资产 {assetId.slice(0, 8)}</span>}
        </div>

        {assetId && (
          <div className="space-y-2 rounded-lg border border-border bg-card p-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="file"
                aria-label="选择字幕文件"
                accept=".srt,.ass,.ssa,.vtt"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null
                  setSubFile(f)
                  setDetectHint('')
                  setSubUploadId(`sub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
                }}
                className="text-xs file:mr-2 file:rounded-md file:border file:border-border file:bg-secondary file:px-2 file:py-1 file:text-xs"
              />
              <Select value={subEncoding} onValueChange={setSubEncoding}>
                <SelectTrigger aria-label="字幕编码" className="h-7 w-28 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">自动编码</SelectItem>
                  <SelectItem value="utf-8">UTF-8</SelectItem>
                  <SelectItem value="gb18030">GB18030</SelectItem>
                  <SelectItem value="big5">Big5</SelectItem>
                  <SelectItem value="shift-jis">Shift-JIS</SelectItem>
                  <SelectItem value="windows-1252">Windows-1252</SelectItem>
                </SelectContent>
              </Select>
              <Input
                aria-label="字幕语言代码"
                value={subLanguage}
                onChange={(e) => setSubLanguage(e.target.value)}
                placeholder="语言如 zh / en"
                className="h-7 w-28 text-xs"
              />
              <AsyncActionButton
                size="sm"
                variant="outline"
                disabled={!subFile}
                pending={detectMutation.isPending}
                onClick={() => detectMutation.mutate()}
              >
                <Sparkles className="h-3 w-3" />
                自动识别
              </AsyncActionButton>
              <AsyncActionButton
                size="sm"
                disabled={!subFile}
                pending={uploadSubMutation.isPending}
                onClick={() => uploadSubMutation.mutate()}
              >
                <Upload className="h-3 w-3" />
                上传字幕
              </AsyncActionButton>
            </div>
            {detectHint && <div className="text-[11px] text-primary">{detectHint}</div>}
          </div>
        )}

        {entries.length > 0 && (
          <div className="divide-y divide-border rounded-lg border border-border bg-card">
            {entries.map((sub) => (
              <div key={sub.id} data-testid="subtitle-entry-row" className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-medium text-foreground">{sub.title || sub.filename}</span>
                    <Badge variant="outline">{sub.language || 'und'}</Badge>
                    <Badge variant="secondary">
                      {sub.source === 'uploaded' ? '已上传' : sub.source === 'embedded' ? '内嵌' : '自动识别'}
                    </Badge>
                    {sub.default && <Badge variant="info">默认</Badge>}
                    {sub.forced && <Badge variant="warning">强制</Badge>}
                    {sub.hidden && <Badge variant="destructive">已隐藏</Badge>}
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground">
                    {sub.filename} {sub.encoding ? `· ${sub.encoding}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditingSub(sub)
                      setEditSubLang(sub.language || '')
                      setEditSubTitle(sub.title || '')
                      setEditSubDefault(Boolean(sub.default))
                      setEditSubForced(Boolean(sub.forced))
                      setEditSubHidden(Boolean(sub.hidden))
                    }}
                  >
                    <Pencil className="h-3 w-3" />
                    修改
                  </Button>
                  {sub.source === 'uploaded' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-rose-600 dark:text-rose-400"
                      onClick={() => setDeleteSubTarget(sub)}
                    >
                      <Trash2 className="h-3 w-3" />
                      删除
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {editingSub && (
          <div className="space-y-2 rounded-lg border border-primary/30 bg-card p-3">
            <div className="font-medium text-foreground">修改字幕属性：{editingSub.filename}</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Input
                aria-label="编辑字幕语言"
                value={editSubLang}
                onChange={(e) => setEditSubLang(e.target.value)}
                placeholder="语言代码如 zh"
              />
              <Input
                aria-label="编辑字幕显示标题"
                value={editSubTitle}
                onChange={(e) => setEditSubTitle(e.target.value)}
                placeholder="显示标题"
              />
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editSubDefault} onChange={(e) => setEditSubDefault(e.target.checked)} />
                <span>默认</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editSubForced} onChange={(e) => setEditSubForced(e.target.checked)} />
                <span>强制</span>
              </label>
              {editingSub.source !== 'embedded' && (
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={editSubHidden} onChange={(e) => setEditSubHidden(e.target.checked)} />
                  <span>隐藏</span>
                </label>
              )}
            </div>
            <div className="flex items-center gap-2">
              <AsyncActionButton size="sm" pending={saveSubMutation.isPending} onClick={() => saveSubMutation.mutate()}>
                保存字幕属性
              </AsyncActionButton>
              <Button size="sm" variant="ghost" onClick={() => setEditingSub(null)}>
                取消
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* 海报与背景图编辑（ImageEditor） */}
      <div data-testid="media-images-panel" className="space-y-2.5 rounded-xl border border-border bg-secondary/25 p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-foreground">
            <ImageIcon className="h-3.5 w-3.5 text-primary" />
            海报与背景图编辑
          </div>
          <div className="flex items-center gap-1.5">
            {(['Primary', 'Backdrop', 'Logo'] as const).map((k) => (
              <Button
                key={k}
                size="sm"
                variant={imageKind === k ? 'default' : 'outline'}
                onClick={() => setImageKind(k)}
              >
                {k === 'Primary' ? '海报' : k === 'Backdrop' ? '背景图' : '透明标识'}
              </Button>
            ))}
          </div>
        </div>

        {imagesQuery.isError && <ErrorState title="读取图片覆盖失败" error={imagesQuery.error} />}

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="file"
            aria-label={`上传${imageKind}图片`}
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) uploadImgMutation.mutate(f)
            }}
            className="text-xs file:mr-2 file:rounded-md file:border file:border-border file:bg-card file:px-2 file:py-1 file:text-xs"
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowCandidates((v) => !v)}
          >
            {showCandidates ? '收起 TMDB 候选' : '选择 TMDB 候选'}
          </Button>
          <AsyncActionButton
            size="sm"
            variant="ghost"
            pending={patchImgMutation.isPending}
            onClick={() => patchImgMutation.mutate({ reset: true })}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            恢复默认图片
          </AsyncActionButton>
        </div>

        {showCandidates && (
          <div className="space-y-2">
            {candidatesQuery.isLoading ? (
              <div className="text-muted-foreground">正在加载 TMDB 图片候选...</div>
            ) : candidatePaths.length === 0 ? (
              <div className="text-muted-foreground">暂无该类型的 TMDB 候选图片。</div>
            ) : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {candidatePaths.slice(0, 10).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => patchImgMutation.mutate({ path: p })}
                    className="overflow-hidden rounded-lg border border-border hover:border-primary cursor-pointer"
                  >
                    <img
                      src={`/api/v1/media/tmdb/image?path=${encodeURIComponent(p)}`}
                      alt="TMDB 候选图"
                      className="h-20 w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteSubTarget)}
        onOpenChange={(o) => !o && setDeleteSubTarget(null)}
        title="确认删除上传的字幕？"
        description={`将删除本地上传的字幕「${deleteSubTarget?.filename ?? ''}」及其登记记录，不影响网盘与视频文件。`}
        confirmLabel="确认删除字幕"
        destructive
        pending={deleteSubMutation.isPending}
        onConfirm={() => {
          if (deleteSubTarget) deleteSubMutation.mutate(deleteSubTarget)
        }}
      />
    </div>
  )
}
