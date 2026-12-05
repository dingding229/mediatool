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

const UNTYPED_GENERIC_CALL = /\b(?:request|post|put|del|patch)\s*<[^>]+>\s*\(/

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

  it('forbids untyped generic request/post/put/del/patch calls anywhere in src/ (A1.3)', () => {
    const generatedDir = resolve(srcRoot, 'api/generated') + '/'
    const violations: string[] = []

    for (const file of collectSourceFiles(srcRoot)) {
      if (file.startsWith(generatedDir) || /\.(test|spec)\./.test(file)) continue
      const content = readFileSync(file, 'utf8')
      if (UNTYPED_GENERIC_CALL.test(content)) {
        violations.push(file.slice(srcRoot.length + 1))
      }
    }

    expect(violations).toEqual([])
  })

  it('requires REST API modules under src/api/ to use typed openapiClient backed by generated schema (A1.3)', () => {
    const apiDir = resolve(srcRoot, 'api')
    const exempt = new Set(['client.ts', 'query-client.ts', 'sse.ts', 'external-test.ts'])
    const violations: string[] = []

    for (const name of readdirSync(apiDir)) {
      const full = resolve(apiDir, name)
      if (statSync(full).isDirectory()) continue
      if (!name.endsWith('.ts') || /\.(test|spec)\./.test(name) || exempt.has(name)) continue
      const content = readFileSync(full, 'utf8')
      if (!/\bopenapiClient\.(GET|POST|PUT|DELETE|PATCH)\(/.test(content)) {
        violations.push(`api/${name}`)
      }
    }

    expect(violations).toEqual([])
  })

  it('forbids casting API responses with `as` assertions in src/pages/ and src/components/ (S7)', () => {
    const targetDirs = [resolve(srcRoot, 'pages'), resolve(srcRoot, 'components')]
    const violations: string[] = []
    const forbidden = /\bas\s+(?:\{|unknown\b|any\b|Record<|Parameters<)/
    const routerAllowlist =
      /location\.search\s*(?:\?\?\s*\{\}\s*\))?\s*as\s+Record<string,\s*unknown>|useParams\(\{\s*strict:\s*false\s*\}\)\s*as\s+\{/

    for (const dir of targetDirs) {
      for (const file of collectSourceFiles(dir)) {
        if (/\.(test|spec)\./.test(file)) continue
        const lines = readFileSync(file, 'utf8').split('\n')
        lines.forEach((line, idx) => {
          if (forbidden.test(line) && !routerAllowlist.test(line)) {
            violations.push(`${file.slice(srcRoot.length + 1)}:${idx + 1}: ${line.trim()}`)
          }
        })
      }
    }

    expect(violations).toEqual([])
  })

  it('keeps generated OpenAPI TypeScript schema present and index.html free of injected business data', () => {
    expect(existsSync(resolve(srcRoot, 'api/generated/schema.d.ts'))).toBe(true)
    const html = readFileSync(resolve(webRoot, 'index.html'), 'utf8')
    expect(html).not.toMatch(/__INITIAL_STATE__|__BUSINESS_DATA__|window\.__/)
  })

  it('forbids bypassing OpenAPI write-request types or hardcoding task control revisions (S19)', () => {
    const apiDir = resolve(srcRoot, 'api')
    const violations: string[] = []

    for (const file of collectSourceFiles(apiDir)) {
      if (file.includes('/generated/') || /\.(test|spec)\./.test(file)) continue
      const lines = readFileSync(file, 'utf8').split('\n')
      lines.forEach((line, idx) => {
        if (/\bbody\s*:\s*[^,\n]+\bas\s+(?:any|unknown|never|Record<)/.test(line)) {
          violations.push(`${file.slice(srcRoot.length + 1)}:${idx + 1}: ${line.trim()}`)
        }
      })
    }

    for (const file of collectSourceFiles(resolve(srcRoot, 'pages'))) {
      if (/\.(test|spec)\./.test(file)) continue
      const lines = readFileSync(file, 'utf8').split('\n')
      lines.forEach((line, idx) => {
        if (/\bcontrolTask\([^)]*,\s*\d+\s*\)/.test(line)) {
          violations.push(`${file.slice(srcRoot.length + 1)}:${idx + 1}: hardcoded revision in controlTask`)
        }
      })
    }

    expect(violations).toEqual([])
  })
})
