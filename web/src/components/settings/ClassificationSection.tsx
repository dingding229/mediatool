import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, FolderTree, Pencil, Plus, Trash2 } from 'lucide-react'
import {
  getClassificationConfig,
  saveClassificationConfig,
  type ClassificationGroup,
  type ClassificationRule,
} from '@/api/settings'
import { queryKeys } from '@/api/query-client'
import { AsyncActionButton } from '@/components/common/AsyncActionButton'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/StateViews'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/sonner'
import {
  countryChoices,
  countrySummary,
  genreChoices,
  genreSummary,
  languageChoices,
  languageSummary,
  mediaTypeLabel,
  type Choice,
} from '@/lib/classification-options'

function cloneGroups(groups: ClassificationGroup[] | null | undefined): ClassificationGroup[] {
  return (groups ?? []).map((g) => ({
    ...g,
    genreIds: [...(g.genreIds ?? [])],
    rules: (g.rules ?? []).map((r) => ({
      ...r,
      genreIds: [...(r.genreIds ?? [])],
      countries: [...(r.countries ?? [])],
      languages: [...(r.languages ?? [])],
    })),
  }))
}

function makeRuleId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `rule-${crypto.randomUUID()}`
  }
  return `rule-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function MultiChoicePicker<T extends string | number>({
  label,
  options,
  selected,
  onChange,
}: {
  label: string
  options: Choice<T>[]
  selected: T[]
  onChange: (next: T[]) => void
}) {
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const set = new Set(selected)
    return options
      .filter((o) => {
        const text = `${o.label} ${String(o.value)}`.toLowerCase()
        return tokens.every((t) => text.includes(t))
      })
      .sort((a, b) => Number(set.has(b.value)) - Number(set.has(a.value)))
  }, [options, selected, query])

  const toggle = (val: T) => {
    if (selected.includes(val)) {
      onChange(selected.filter((x) => x !== val))
    } else {
      onChange([...selected, val])
    }
  }

  return (
    <div className="space-y-1.5 rounded-xl border border-border bg-secondary/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground">
          {label}（已选 {selected.length}）
        </span>
        {selected.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
          >
            清空
          </button>
        )}
      </div>
      <Input
        aria-label={`筛选${label}`}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`搜索${label}...`}
        className="h-8 text-xs"
      />
      <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto pt-1">
        {filtered.slice(0, 60).map((opt) => {
          const active = selected.includes(opt.value)
          return (
            <button
              key={String(opt.value)}
              type="button"
              onClick={() => toggle(opt.value)}
              className={`rounded-lg border px-2 py-1 text-[11px] transition-colors cursor-pointer ${
                active
                  ? 'border-primary bg-[var(--accent-soft)] font-medium text-primary'
                  : 'border-border bg-card text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
              }`}
            >
              {opt.label}
            </button>
          )
        })}
        {filtered.length === 0 && <span className="text-[11px] text-muted-foreground">无匹配项</span>}
      </div>
    </div>
  )
}

interface EditorState {
  groupIndex: number
  ruleIndex: number
  groupMode: boolean
  name: string
  directory: string
  enabled: boolean
  mediaType: string
  genreIds: number[]
  countries: string[]
  languages: string[]
}

export function ClassificationSection() {
  const queryClient = useQueryClient()
  const classificationQuery = useQuery({
    queryKey: queryKeys.settings.classification,
    queryFn: getClassificationConfig,
  })

  const [draftGroups, setDraftGroups] = useState<ClassificationGroup[]>([])
  const [dirty, setDirty] = useState(false)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [editorError, setEditorError] = useState('')
  const [removal, setRemoval] = useState<{ g: number; r: number; label: string } | null>(null)

  useEffect(() => {
    if (classificationQuery.data) {
      setDraftGroups(cloneGroups(classificationQuery.data.value?.groups))
      setDirty(false)
    }
  }, [classificationQuery.data])

  const saveMutation = useMutation({
    mutationFn: () =>
      saveClassificationConfig({
        revision: classificationQuery.data?.revision ?? 1,
        value: { groups: draftGroups },
      }),
    onSuccess: (updated) => {
      setDraftGroups(cloneGroups(updated.value?.groups))
      setDirty(false)
      toast.success('目录分类规则已保存')
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.classification })
    },
  })

  const openEditor = (groupIndex: number, ruleIndex = -1, groupMode = true) => {
    setEditorError('')
    const group = groupIndex >= 0 ? draftGroups[groupIndex] : undefined
    const rule = !groupMode && group && ruleIndex >= 0 ? (group.rules ?? [])[ruleIndex] : undefined
    const target = groupMode ? group : rule
    setEditor({
      groupIndex,
      ruleIndex,
      groupMode,
      name: target?.name ?? '',
      directory: target?.directory ?? '',
      enabled: target?.enabled ?? true,
      mediaType: group?.mediaType || 'movie',
      genreIds: [...(target?.genreIds ?? [])],
      countries: [...(rule?.countries ?? [])],
      languages: [...(rule?.languages ?? [])],
    })
  }

  const applyEditor = () => {
    if (!editor) return
    const trimmedName = editor.name.trim()
    if (!trimmedName) {
      setEditorError('请填写分类名称')
      return
    }
    const dir = editor.directory.trim() || trimmedName
    if (dir.startsWith('/') || dir.startsWith('\\') || dir.includes('..')) {
      setEditorError('目标目录仅支持相对路径，不能包含上级目录（..）')
      return
    }

    const next = cloneGroups(draftGroups)
    if (editor.groupMode) {
      const existing = editor.groupIndex >= 0 ? next[editor.groupIndex] : undefined
      const updatedGroup: ClassificationGroup = {
        id: existing?.id || makeRuleId(),
        name: trimmedName,
        directory: dir,
        enabled: editor.enabled,
        mediaType: editor.mediaType,
        genreIds: [...editor.genreIds],
        rules: existing?.rules ?? [],
      }
      if (existing) {
        next[editor.groupIndex] = updatedGroup
      } else {
        next.push(updatedGroup)
      }
    } else {
      const group = next[editor.groupIndex]
      if (!group) return
      const rules = [...(group.rules ?? [])]
      const existing = editor.ruleIndex >= 0 ? rules[editor.ruleIndex] : undefined
      const updatedRule: ClassificationRule = {
        id: existing?.id || makeRuleId(),
        name: trimmedName,
        directory: dir,
        enabled: editor.enabled,
        genreIds: [...editor.genreIds],
        countries: [...editor.countries],
        languages: [...editor.languages],
      }
      if (existing) {
        rules[editor.ruleIndex] = updatedRule
      } else {
        rules.push(updatedRule)
      }
      group.rules = rules
    }
    setDraftGroups(next)
    setDirty(true)
    setEditor(null)
  }

  const moveItem = (g: number, r: number, delta: number) => {
    const next = cloneGroups(draftGroups)
    if (r < 0) {
      const target = g + delta
      if (target < 0 || target >= next.length) return
      const [row] = next.splice(g, 1)
      if (row) next.splice(target, 0, row)
    } else {
      const group = next[g]
      const rules = group?.rules
      if (!rules) return
      const target = r + delta
      if (target < 0 || target >= rules.length) return
      const [row] = rules.splice(r, 1)
      if (row) rules.splice(target, 0, row)
    }
    setDraftGroups(next)
    setDirty(true)
  }

  const toggleGroupEnabled = (g: number, checked: boolean) => {
    const next = cloneGroups(draftGroups)
    if (!next[g]) return
    next[g].enabled = checked
    setDraftGroups(next)
    setDirty(true)
  }

  const toggleRuleEnabled = (g: number, r: number, checked: boolean) => {
    const next = cloneGroups(draftGroups)
    const rule = next[g]?.rules?.[r]
    if (!rule) return
    rule.enabled = checked
    setDraftGroups(next)
    setDirty(true)
  }

  const confirmRemove = () => {
    if (!removal) return
    const next = cloneGroups(draftGroups)
    if (removal.r < 0) {
      next.splice(removal.g, 1)
    } else {
      next[removal.g]?.rules?.splice(removal.r, 1)
    }
    setDraftGroups(next)
    setDirty(true)
    setRemoval(null)
  }

  return (
    <Card data-testid="classification-section">
      <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>目录分类</CardTitle>
          <CardDescription>
            按从上到下的顺序匹配，先选媒体分组，再按地区、题材和语言分流。仅影响新确认入库，不移动已有媒体。
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => openEditor(-1, -1, true)}>
            <Plus className="h-3.5 w-3.5" />
            添加分类分组
          </Button>
          <AsyncActionButton
            size="sm"
            pending={saveMutation.isPending}
            disabled={!dirty}
            onClick={() => saveMutation.mutate()}
          >
            保存目录分类
          </AsyncActionButton>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {saveMutation.error && <ErrorState title="保存目录分类失败" error={saveMutation.error} />}
        {classificationQuery.isLoading ? (
          <LoadingSkeleton rows={3} cards={0} />
        ) : classificationQuery.isError ? (
          <ErrorState
            title="读取目录分类失败"
            error={classificationQuery.error}
            onRetry={() => void classificationQuery.refetch()}
          />
        ) : draftGroups.length === 0 ? (
          <EmptyState
            icon={FolderTree}
            title="尚未设置目录分类"
            description="添加电影、电视剧或动漫分组后，可继续细化地区、题材与语言分流规则。"
            actionLabel="添加分类分组"
            onAction={() => openEditor(-1, -1, true)}
          />
        ) : (
          <div className="space-y-3">
            {draftGroups.map((group, gIdx) => {
              const rules = group.rules ?? []
              return (
                <div
                  key={group.id}
                  data-testid="classification-group-item"
                  className="rounded-xl border border-border bg-secondary/20 p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">{group.name}</span>
                        <Badge variant="outline">{mediaTypeLabel(group.mediaType)}</Badge>
                        <Badge variant={group.enabled ? 'success' : 'secondary'}>
                          {group.enabled ? '已启用' : '已停用'}
                        </Badge>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        目录：<span className="font-mono text-foreground">{group.directory || '—'}</span> ·{' '}
                        {genreSummary(group.genreIds)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Switch
                        aria-label={`启用分组 ${group.name}`}
                        checked={group.enabled}
                        onCheckedChange={(checked) => toggleGroupEnabled(gIdx, checked)}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`上移分组 ${group.name}`}
                        disabled={gIdx === 0}
                        onClick={() => moveItem(gIdx, -1, -1)}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`下移分组 ${group.name}`}
                        disabled={gIdx === draftGroups.length - 1}
                        onClick={() => moveItem(gIdx, -1, 1)}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openEditor(gIdx, -1, false)}>
                        <Plus className="h-3.5 w-3.5" />
                        添加子规则
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`编辑分组 ${group.name}`}
                        onClick={() => openEditor(gIdx, -1, true)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        编辑
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-rose-600 dark:text-rose-400"
                        aria-label={`删除分组 ${group.name}`}
                        onClick={() => setRemoval({ g: gIdx, r: -1, label: group.name })}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  {rules.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                      暂无细分规则，匹配后直接使用分组目录。
                    </div>
                  ) : (
                    <div className="divide-y divide-border rounded-lg border border-border bg-card">
                      {rules.map((rule, rIdx) => (
                        <div
                          key={rule.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-foreground">{rule.name}</span>
                              <span className="font-mono text-[11px] text-muted-foreground">
                                目录：{rule.directory || '—'}
                              </span>
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {countrySummary(rule.countries)} · {genreSummary(rule.genreIds)} ·{' '}
                              {languageSummary(rule.languages)}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Switch
                              aria-label={`启用规则 ${rule.name}`}
                              checked={rule.enabled}
                              onCheckedChange={(checked) => toggleRuleEnabled(gIdx, rIdx, checked)}
                            />
                            <Button
                              size="sm"
                              variant="outline"
                              aria-label={`上移规则 ${rule.name}`}
                              disabled={rIdx === 0}
                              onClick={() => moveItem(gIdx, rIdx, -1)}
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              aria-label={`下移规则 ${rule.name}`}
                              disabled={rIdx === rules.length - 1}
                              onClick={() => moveItem(gIdx, rIdx, 1)}
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              aria-label={`编辑规则 ${rule.name}`}
                              onClick={() => openEditor(gIdx, rIdx, false)}
                            >
                              编辑
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-rose-600 dark:text-rose-400"
                              aria-label={`删除规则 ${rule.name}`}
                              onClick={() => setRemoval({ g: gIdx, r: rIdx, label: rule.name })}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
        {dirty && (
          <div className="text-xs text-amber-600 dark:text-amber-400">
            有未保存的目录分类改动，请点击右上角「保存目录分类」提交生效。
          </div>
        )}
      </CardContent>

      {/* 新增/编辑分组或分流规则弹窗 */}
      <Dialog open={Boolean(editor)} onOpenChange={(open) => !open && setEditor(null)}>
        <DialogContent className="max-w-[560px]">
          <DialogHeader>
            <DialogTitle>{editor?.groupMode ? '编辑媒体分组' : '编辑分流规则'}</DialogTitle>
            <DialogDescription>修改先应用到草稿，点击「保存目录分类」后写入服务器。</DialogDescription>
          </DialogHeader>
          {editor && (
            <DialogBody className="max-h-[65vh] space-y-3.5 overflow-y-auto">
              {editorError && (
                <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  {editorError}
                </div>
              )}
              <div className="space-y-1">
                <label htmlFor="classification-name" className="text-xs font-medium text-muted-foreground">
                  分类名称
                </label>
                <Input
                  id="classification-name"
                  value={editor.name}
                  onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                  placeholder="如 华语电影 / 日漫"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="classification-directory" className="text-xs font-medium text-muted-foreground">
                  目标目录（留空使用分类名称）
                </label>
                <Input
                  id="classification-directory"
                  value={editor.directory}
                  onChange={(e) => setEditor({ ...editor, directory: e.target.value })}
                  placeholder="留空使用分类名称"
                />
              </div>
              {editor.groupMode && (
                <div className="space-y-1.5">
                  <label htmlFor="classification-media-type" className="text-xs font-medium text-muted-foreground">
                    媒体类型
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={editor.mediaType}
                      onValueChange={(v) => setEditor({ ...editor, mediaType: v })}
                    >
                      <SelectTrigger id="classification-media-type" className="w-40">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="movie">电影</SelectItem>
                        <SelectItem value="series">电视剧</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setEditor({ ...editor, mediaType: 'series', genreIds: [16] })}
                    >
                      设为动漫分组
                    </Button>
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/30 px-3 py-2">
                <span className="text-xs font-medium text-foreground">启用该分类</span>
                <Switch
                  aria-label="启用该分类"
                  checked={editor.enabled}
                  onCheckedChange={(checked) => setEditor({ ...editor, enabled: checked })}
                />
              </div>

              <MultiChoicePicker
                label="题材"
                options={genreChoices(editor.mediaType, editor.genreIds)}
                selected={editor.genreIds}
                onChange={(genreIds) => setEditor({ ...editor, genreIds })}
              />
              {!editor.groupMode && (
                <>
                  <MultiChoicePicker
                    label="国家或地区"
                    options={countryChoices(editor.countries)}
                    selected={editor.countries}
                    onChange={(countries) => setEditor({ ...editor, countries })}
                  />
                  <MultiChoicePicker
                    label="原始语言"
                    options={languageChoices(editor.languages)}
                    selected={editor.languages}
                    onChange={(languages) => setEditor({ ...editor, languages })}
                  />
                </>
              )}
            </DialogBody>
          )}
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setEditor(null)}>
              取消
            </Button>
            <Button size="sm" onClick={applyEditor}>
              应用到草稿
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(removal)}
        onOpenChange={(open) => !open && setRemoval(null)}
        title="删除分类规则？"
        description={`将从草稿中移除「${removal?.label ?? ''}」，点击「保存目录分类」后生效；不会移动或删除已有媒体。`}
        confirmLabel="从草稿删除"
        destructive
        onConfirm={confirmRemove}
      />
    </Card>
  )
}
