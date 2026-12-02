import { Construction } from 'lucide-react'
import { PageHeader } from '@/components/common/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { WorkspaceDef } from '@/navigation/pages'
import { useTabSearch } from '@/router/use-tab-search'

export function MigratingWorkspacePage({ workspace }: { workspace: WorkspaceDef }) {
  const validTabIds = workspace.tabs.map((t) => t.id)
  const { activeTab, setTab } = useTabSearch(validTabIds[0] ?? '', validTabIds)
  const currentTab = workspace.tabs.find((t) => t.id === activeTab)

  return (
    <div className="space-y-5">
      <PageHeader title={workspace.label} description={workspace.description} />

      {workspace.tabs.length > 0 && (
        <Tabs value={activeTab} onValueChange={(next) => setTab(next)}>
          <TabsList>
            {workspace.tabs.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id}>
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-accent-foreground">
              <Construction className="h-4 w-4" />
            </span>
            <div>
              <CardTitle>
                {workspace.label}
                {currentTab ? ` · ${currentTab.label}` : ''}
              </CardTitle>
              <CardDescription className="mt-1">该页面正在迁移至新版界面</CardDescription>
            </div>
          </div>
          <Badge variant="default">迁移中</Badge>
        </CardHeader>
        <CardContent className="text-[13px] leading-relaxed text-muted-foreground">
          新版应用底座、认证、导航路由、主题与接口层已就绪，本工作区的完整业务交互将在后续批次陆续上线。
        </CardContent>
      </Card>
    </div>
  )
}
