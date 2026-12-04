import type { PluginFormNode } from '@/api/plugins'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'

interface PluginConfigFormProps {
  nodes: PluginFormNode[]
  model: Record<string, unknown>
  onChange: (next: Record<string, unknown>) => void
  disabled?: boolean
}

export function PluginConfigForm({ nodes, model, onChange, disabled }: PluginConfigFormProps) {
  const setField = (key: string, value: unknown) => {
    onChange({ ...model, [key]: value })
  }

  const renderNode = (node: PluginFormNode, index: number) => {
    const key = node.model || `${node.component || 'node'}-${index}`
    const label = node.props?.label || node.props?.title || node.model || ''
    const hint = node.props?.hint || ''

    if (node.component === 'VAlert') {
      return (
        <div
          key={key}
          className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
        >
          {label}
        </div>
      )
    }

    if (node.component === 'VDetails') {
      return (
        <details key={key} className="rounded-xl border border-border bg-secondary/20 p-3 text-xs">
          <summary className="cursor-pointer font-medium text-foreground">{label || '高级选项'}</summary>
          <div className="mt-3 space-y-3">
            {(node.children ?? []).map((child, ci) => renderNode(child, ci))}
          </div>
        </details>
      )
    }

    if (!node.model) {
      if (node.children?.length) {
        return (
          <div key={key} className="space-y-3">
            {node.children.map((child, ci) => renderNode(child, ci))}
          </div>
        )
      }
      return null
    }

    const fieldKey = node.model
    const rawVal = model[fieldKey]

    if (node.component === 'VSwitch') {
      return (
        <div
          key={key}
          className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/30 px-3.5 py-2.5"
        >
          <div className="space-y-0.5 text-xs">
            <div className="font-medium text-foreground">{label}</div>
            {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
          </div>
          <Switch
            aria-label={label}
            checked={Boolean(rawVal)}
            disabled={disabled}
            onCheckedChange={(checked) => setField(fieldKey, checked)}
          />
        </div>
      )
    }

    if (node.component === 'VSelect') {
      const items = (node.props?.items ?? []).map((item) =>
        typeof item === 'string'
          ? { label: item, value: item }
          : { label: item.title || item.label || String(item.value), value: String(item.value) },
      )
      return (
        <div key={key} className="space-y-1">
          <label htmlFor={`plugin-cfg-${fieldKey}`} className="text-xs font-medium text-muted-foreground">
            {label}
          </label>
          <Select
            value={rawVal === undefined || rawVal === null ? '' : String(rawVal)}
            disabled={disabled}
            onValueChange={(v) => setField(fieldKey, v)}
          >
            <SelectTrigger id={`plugin-cfg-${fieldKey}`} aria-label={label}>
              <SelectValue placeholder={node.props?.placeholder || `选择${label}`} />
            </SelectTrigger>
            <SelectContent>
              {items.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
        </div>
      )
    }

    if (node.component === 'VNumberInput') {
      return (
        <div key={key} className="space-y-1">
          <label htmlFor={`plugin-cfg-${fieldKey}`} className="text-xs font-medium text-muted-foreground">
            {label}
          </label>
          <Input
            id={`plugin-cfg-${fieldKey}`}
            type="number"
            min={node.props?.min}
            max={node.props?.max}
            disabled={disabled}
            value={rawVal === undefined || rawVal === null ? '' : String(rawVal)}
            onChange={(e) => {
              const s = e.target.value
              setField(fieldKey, s === '' ? '' : Number(s))
            }}
            placeholder={node.props?.placeholder}
          />
          {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
        </div>
      )
    }

    const isCron = node.component === 'VCronInput'
    return (
      <div key={key} className="space-y-1">
        <label htmlFor={`plugin-cfg-${fieldKey}`} className="text-xs font-medium text-muted-foreground">
          {label}
        </label>
        <Input
          id={`plugin-cfg-${fieldKey}`}
          disabled={disabled}
          value={rawVal === undefined || rawVal === null ? '' : String(rawVal)}
          onChange={(e) => setField(fieldKey, e.target.value)}
          placeholder={node.props?.placeholder || (isCron ? '*/30 * * * *' : undefined)}
          className={isCron ? 'font-mono text-xs' : undefined}
        />
        {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
      </div>
    )
  }

  return <div className="space-y-3.5">{nodes.map((n, i) => renderNode(n, i))}</div>
}
