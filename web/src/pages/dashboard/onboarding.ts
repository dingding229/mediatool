import { connectionHealth, type ConnectionHealthLike } from '@/api/connections'
import type { DashboardSummary, OnboardingStepKey } from '@/api/system'

export type DependencyConnection = ConnectionHealthLike & { kind: string }

export interface DependencyCardStatus {
  done: boolean
  status: '已配置' | '连接异常' | '待配置'
  variant: 'success' | 'destructive' | 'warning'
}

/**
 * Single source of truth for core dependency health on Dashboard, matching
 * backend dashboard_summary.go (enabled and the last check did not fail; not yet checked counts as configured).
 */
export function evaluateDependencyStatus(
  connections: ReadonlyArray<DependencyConnection>,
  kinds: ReadonlyArray<string>,
): DependencyCardStatus {
  const matched = connections.filter((c) => kinds.includes(c.kind) && c.enabled)
  if (matched.some((c) => connectionHealth(c) !== 'failed')) {
    return { done: true, status: '已配置', variant: 'success' }
  }
  if (matched.length > 0) {
    return { done: false, status: '连接异常', variant: 'destructive' }
  }
  return { done: false, status: '待配置', variant: 'warning' }
}

export interface OnboardingStepView {
  key: OnboardingStepKey
  order: number
  title: string
  description: string
  done: boolean
  to: string
  tab?: string
}

const STEP_META: Record<
  OnboardingStepKey,
  { order: number; title: string; description: string; to: string; tab?: string }
> = {
  storage: {
    order: 1,
    title: '1. 连接 115 / CloudDrive2',
    description: '完成网盘授权与挂载，启用云端浏览与 302 播放',
    to: '/connections',
    tab: 'storage',
  },
  downloader: {
    order: 2,
    title: '2. 配置下载器',
    description: '接管搜索投递与自动上传入库流程',
    to: '/connections',
    tab: 'downloader',
  },
  tmdb: {
    order: 3,
    title: '3. 填写 TMDB 元数据密钥',
    description: '用于精准识别影视海报、剧集季集与分类规则',
    to: '/connections',
    tab: 'aux',
  },
  sites: {
    order: 4,
    title: '4. 加载站点模板并添加 PT 账号',
    description: '从内置站点目录勾选模板并配置站点账号',
    to: '/sites',
    tab: 'templates',
  },
  classification: {
    order: 5,
    title: '5. 确认命名与分类规则',
    description: '核对电影、剧集、动漫的归档目录模板',
    to: '/settings',
    tab: 'naming',
  },
}

const ORDERED_KEYS: OnboardingStepKey[] = ['storage', 'downloader', 'tmdb', 'sites', 'classification']

export function mapOnboardingSteps(
  summary?: DashboardSummary | null,
  connections?: ReadonlyArray<DependencyConnection>,
): {
  steps: OnboardingStepView[]
  completed: number
  total: number
  complete: boolean
} {
  const doneByKey = new Map<OnboardingStepKey, boolean>()
  const summarySteps = summary?.onboarding?.steps ?? []
  for (const s of summarySteps) {
    doneByKey.set(s.key, Boolean(s.done))
  }

  // Fallback to live connection health only when summary has not loaded yet
  if (summarySteps.length === 0 && connections && connections.length > 0) {
    doneByKey.set('storage', evaluateDependencyStatus(connections, ['open115', 'clouddrive2']).done)
    doneByKey.set('downloader', evaluateDependencyStatus(connections, ['qbittorrent']).done)
    doneByKey.set('tmdb', evaluateDependencyStatus(connections, ['tmdb']).done)
  }

  const steps: OnboardingStepView[] = ORDERED_KEYS.map((key) => {
    const meta = STEP_META[key]
    return {
      key,
      order: meta.order,
      title: meta.title,
      description: meta.description,
      done: doneByKey.get(key) ?? false,
      to: meta.to,
      tab: meta.tab,
    }
  })

  const completed = steps.filter((s) => s.done).length
  const total = steps.length
  const complete = total > 0 && completed === total
  return { steps, completed, total, complete }
}
