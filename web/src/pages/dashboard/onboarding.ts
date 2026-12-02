import type { DashboardSummary, OnboardingStepKey } from '@/api/system'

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

export function mapOnboardingSteps(summary?: DashboardSummary | null): {
  steps: OnboardingStepView[]
  completed: number
  total: number
  complete: boolean
} {
  const doneByKey = new Map<OnboardingStepKey, boolean>()
  for (const s of summary?.onboarding?.steps ?? []) {
    doneByKey.set(s.key, Boolean(s.done))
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
  const complete = Boolean(summary?.onboarding?.complete) || (total > 0 && completed === total)
  return { steps, completed, total, complete }
}
