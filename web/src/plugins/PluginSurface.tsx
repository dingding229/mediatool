import React, { useEffect, useState } from 'react'
import { ErrorState, LoadingSkeleton } from '@/components/common/StateViews'
import { loadPluginUI, type PluginSurfaceComponent } from './esm'

interface PluginSurfaceHostProps {
  pluginId: string
  instanceId: string
  pageKey?: string
}

class PluginErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return <ErrorState title="插件界面渲染异常" error={this.state.error} />
    }
    return this.props.children
  }
}

export function PluginSurface({ pluginId, instanceId, pageKey }: PluginSurfaceHostProps) {
  const [Component, setComponent] = useState<PluginSurfaceComponent | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setComponent(null)

    loadPluginUI(pluginId)
      .then((comp) => {
        if (!cancelled) {
          setComponent(() => comp)
          setLoading(false)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err : new Error(String(err)))
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [pluginId])

  if (loading) {
    return <LoadingSkeleton rows={2} cards={0} />
  }
  if (error || !Component) {
    return <ErrorState title="插件界面加载失败" error={error ?? new Error('未找到插件组件')} />
  }

  return (
    <PluginErrorBoundary>
      <Component instanceId={instanceId} pluginId={pluginId} pageKey={pageKey} />
    </PluginErrorBoundary>
  )
}
