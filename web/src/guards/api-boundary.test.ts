import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const webRoot = resolve(__dirname, '../..')
const srcRoot = resolve(webRoot, 'src')

function collectSourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = resolve(dir, name)
    if (statSync(full).isDirectory()) return collectSourceFiles(full)
    return /\.(ts|tsx|js|jsx)$/.test(name) ? [full] : []
  })
}

describe('API Layer & Build Boundary Guards', () => {
  it('forbids direct browser transports (fetch/EventSource/WebSocket/XMLHttpRequest) outside src/api/', () => {
    const apiDir = resolve(srcRoot, 'api') + '/'
    const violations: string[] = []

    for (const file of collectSourceFiles(srcRoot)) {
      if (file.startsWith(apiDir) || /\.(test|spec)\./.test(file)) continue
      const content = readFileSync(file, 'utf8')
      if (/\bfetch\s*\(|new\s+(?:EventSource|WebSocket)\b|\bXMLHttpRequest\b/.test(content)) {
        violations.push(file.slice(srcRoot.length + 1))
      }
    }

    expect(violations).toEqual([])
  })

  it('keeps generated OpenAPI TypeScript schema present and index.html free of injected business data', () => {
    expect(existsSync(resolve(srcRoot, 'api/generated/schema.d.ts'))).toBe(true)
    const html = readFileSync(resolve(webRoot, 'index.html'), 'utf8')
    expect(html).not.toMatch(/__INITIAL_STATE__|__BUSINESS_DATA__|window\.__/)
  })
})
