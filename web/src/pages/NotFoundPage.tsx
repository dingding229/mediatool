import { useNavigate } from '@tanstack/react-router'
import { Compass } from 'lucide-react'
import { EmptyState } from '@/components/common/StateViews'

export function NotFoundPage() {
  const navigate = useNavigate()
  return (
    <div className="mx-auto max-w-lg py-10">
      <EmptyState
        icon={Compass}
        title="页面不存在"
        description="您访问的地址不存在或已迁移。请返回首页或使用 ⌘K 快速搜索目标功能。"
        actionLabel="返回首页"
        onAction={() => void navigate({ to: '/dashboard', replace: true })}
      />
    </div>
  )
}
