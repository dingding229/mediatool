import type React from 'react'
import {
  Activity,
  Download,
  Film,
  FolderCheck,
  FolderOpen,
  Home,
  Link2,
  PlayCircle,
  Puzzle,
  Search,
  Settings,
  Star,
  Ticket,
} from 'lucide-react'

export type WorkspaceId =
  | 'dashboard'
  | 'search'
  | 'subscriptions'
  | 'downloads'
  | 'library'
  | 'organize'
  | 'files'
  | 'playback'
  | 'connections'
  | 'sites'
  | 'plugins'
  | 'ops'
  | 'settings'

export interface WorkspaceTabDef {
  id: string
  label: string
  keywords?: string
}

export interface WorkspaceDef {
  id: WorkspaceId
  path: `/${WorkspaceId}`
  label: string
  group: '' | '获取' | '媒体' | '系统'
  description: string
  icon: React.ComponentType<{ className?: string }>
  tabs: WorkspaceTabDef[]
}

export const WORKSPACES: WorkspaceDef[] = [
  {
    id: 'dashboard',
    path: '/dashboard',
    label: '首页',
    group: '',
    description: '配置引导、依赖就绪、待处理事项与服务器概况',
    icon: Home,
    tabs: [],
  },
  {
    id: 'search',
    path: '/search',
    label: '搜索',
    group: '获取',
    description: '检索作品信息、全站点资源与搜索历史',
    icon: Search,
    tabs: [
      { id: 'query', label: '资源搜索', keywords: 'TMDB 影片 剧集 站点' },
      { id: 'discover', label: '发现推荐', keywords: '榜单 推荐 插件' },
      { id: 'history', label: '搜索历史', keywords: '缓存 记录' },
    ],
  },
  {
    id: 'subscriptions',
    path: '/subscriptions',
    label: '订阅',
    group: '获取',
    description: '管理自动跟进规则、洗版与巡检明细',
    icon: Star,
    tabs: [],
  },
  {
    id: 'downloads',
    path: '/downloads',
    label: '下载',
    group: '获取',
    description: '下载任务、115 上传入库与手动磁力添加',
    icon: Download,
    tabs: [
      { id: 'tasks', label: '下载任务', keywords: 'qBittorrent 同步 清理' },
      { id: 'uploads', label: '上传入库', keywords: '115 转存 会话' },
      { id: 'manual', label: '手动添加', keywords: '磁力 种子 导入' },
    ],
  },
  {
    id: 'library',
    path: '/library',
    label: '媒体库',
    group: '媒体',
    description: '海报墙浏览、剧集季集文件路径与字幕管理',
    icon: Film,
    tabs: [],
  },
  {
    id: 'organize',
    path: '/organize',
    label: '入库整理',
    group: '媒体',
    description: '待确认候选、目录扫描、已入库资产与历史对账',
    icon: FolderCheck,
    tabs: [
      { id: 'candidates', label: '待确认', keywords: '识别 候选 批量确认' },
      { id: 'scans', label: '扫描', keywords: '定时扫描 目录' },
      { id: 'assets', label: '已入库', keywords: '资产 身份修正 授权' },
      { id: 'history', label: '整理历史', keywords: '对账 修复' },
    ],
  },
  {
    id: 'files',
    path: '/files',
    label: '文件',
    group: '媒体',
    description: '本地与云盘目录浏览、STRM 输出与 302 诊断',
    icon: FolderOpen,
    tabs: [
      { id: 'browser', label: '文件浏览', keywords: '115 CloudDrive2 重命名 移动' },
      { id: 'strm', label: 'STRM 目录', keywords: '播放入口 只读' },
      { id: 'tools', label: 'STRM 工具', keywords: '302 诊断 批量修复' },
    ],
  },
  {
    id: 'playback',
    path: '/playback',
    label: '播放服务',
    group: '媒体',
    description: '内置 Emby 兼容协议、媒体用户、UA 准入与播放统计',
    icon: PlayCircle,
    tabs: [
      { id: 'settings', label: '服务设置', keywords: 'Emby 监听地址 媒体库映射' },
      { id: 'users', label: '媒体用户', keywords: '账号 密码 权限' },
      { id: 'players', label: '播放器准入', keywords: 'UA 白名单 黑名单 Infuse' },
      { id: 'sessions', label: '在线会话', keywords: '设备 撤销' },
      { id: 'processing', label: '预处理', keywords: '探测 截图 ffprobe' },
      { id: 'ips', label: '播放统计', keywords: 'IP 记录 保留天数' },
      { id: 'ip-blocklist', label: 'IP 黑名单', keywords: 'CIDR 拦截' },
    ],
  },
  {
    id: 'connections',
    path: '/connections',
    label: '连接',
    group: '系统',
    description: '115 授权、CloudDrive2、下载器、通知渠道与代理',
    icon: Link2,
    tabs: [
      { id: 'storage', label: '115 / CD2', keywords: '网盘 扫码 挂载' },
      { id: 'downloader', label: '下载器', keywords: 'qBittorrent 节点' },
      { id: 'notifications', label: '通知渠道', keywords: 'Telegram Bark 告警' },
      { id: 'aux', label: 'TMDB / 代理', keywords: '元数据 网络代理 连通性' },
    ],
  },
  {
    id: 'sites',
    path: '/sites',
    label: '站点',
    group: '系统',
    description: 'PT 站点账号、指标采集与内置站点模板',
    icon: Ticket,
    tabs: [
      { id: 'accounts', label: '站点账号', keywords: 'PT Cookie 签到 分享率' },
      { id: 'templates', label: '站点模板', keywords: '内置模板 加载' },
    ],
  },
  {
    id: 'plugins',
    path: '/plugins',
    label: '插件',
    group: '系统',
    description: '已安装插件实例、内置插件目录与权限确认',
    icon: Puzzle,
    tabs: [
      { id: 'installed', label: '已安装', keywords: '实例 别名 权限确认' },
      { id: 'catalog', label: '插件目录', keywords: '内置插件 安装 搜索' },
      { id: 'workflows', label: '自动化工作流', keywords: '工作流 DAG 编排 审批 运行' },
    ],
  },
  {
    id: 'ops',
    path: '/ops',
    label: '运维',
    group: '系统',
    description: '任务队列、运行检查、趋势图、备份恢复与日志',
    icon: Activity,
    tabs: [
      { id: 'jobs', label: '任务列表', keywords: '队列 实时 重试' },
      { id: 'health', label: '运行检查', keywords: '数据库 Redis 体检' },
      { id: 'trends', label: '运行趋势', keywords: 'CPU 内存 磁盘 图表' },
      { id: 'maintenance', label: '备份与恢复', keywords: '网页恢复 快照 告警' },
      { id: 'logs', label: '日志', keywords: '级别 排查' },
      { id: 'cache', label: '缓存', keywords: 'TMDB 清理' },
    ],
  },
  {
    id: 'settings',
    path: '/settings',
    label: '设置',
    group: '系统',
    description: '通用访问、命名分类、外部 API、账号安全与更新',
    icon: Settings,
    tabs: [
      { id: 'general', label: '通用与访问', keywords: '域名 端口 STRM' },
      { id: 'naming', label: '命名与分类', keywords: '分类规则 目录模板' },
      { id: 'automation', label: '搜索订阅', keywords: '调度 定时' },
      { id: 'api', label: '外部 API', keywords: '令牌 凭据 调用记录' },
      { id: 'mobile', label: '移动端', keywords: 'PWA 安装' },
      { id: 'security', label: '账号安全', keywords: '会话 修改密码 引导' },
      { id: 'about', label: '关于与更新', keywords: '版本 检查更新 在线更新' },
    ],
  },
]

export function findWorkspace(pathname: string): WorkspaceDef | undefined {
  return WORKSPACES.find((w) => pathname === w.path || pathname.startsWith(`${w.path}/`))
}

export interface CommandEntry {
  id: string
  label: string
  description: string
  group: string
  path: string
  tab?: string
  keywords: string
}

/**
 * Full command palette index covering all 13 workspaces and every sub-tab (S1-34).
 */
export const COMMAND_ENTRIES: CommandEntry[] = WORKSPACES.flatMap((ws) => {
  const pageEntry: CommandEntry = {
    id: ws.id,
    label: ws.label,
    description: ws.description,
    group: ws.group || '概览',
    path: ws.path,
    keywords: `${ws.label} ${ws.group} ${ws.description}`,
  }
  const tabEntries: CommandEntry[] = ws.tabs.map((tab) => ({
    id: `${ws.id}:${tab.id}`,
    label: `${ws.label} › ${tab.label}`,
    description: ws.description,
    group: ws.group || '概览',
    path: ws.path,
    tab: tab.id,
    keywords: `${ws.label} ${tab.label} ${tab.keywords ?? ''} ${ws.description}`,
  }))
  return [pageEntry, ...tabEntries]
})
