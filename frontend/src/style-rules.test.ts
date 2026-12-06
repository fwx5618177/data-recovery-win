import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

function walkFiles(dir: string, exts: string[]): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      out.push(...walkFiles(full, exts))
    } else if (exts.some((ext) => name.endsWith(ext))) {
      out.push(full)
    }
  }
  return out
}

const SRC_DIR = join(process.cwd(), 'src')

describe('frontend code & UI style guardrails (AGENTS.md + claude.md)', () => {
  it('enforces single-side border and accent-stripe prohibition except explicitly annotated graphic exceptions', () => {
    const files = walkFiles(SRC_DIR, ['.css', '.tsx'])
    const violations: string[] = []
    const re =
      /\bborder-(?:top|bottom|left|right)(?:-(?:color|width|style))?\s*:|\bborder(?:Top|Bottom|Left|Right)(?:Color|Width|Style)?\s*:|inset\s+[+-]?[2-9]px\s+0\s+0|inset\s+0\s+[+-]?[2-9]px\s+0/

    for (const file of files) {
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue
      const lines = readFileSync(file, 'utf8').split('\n')
      for (let i = 0; i < lines.length; i++) {
        if (!re.test(lines[i])) continue
        // Allow only when explicitly annotated with "单边 border 例外" within preceding 6 lines
        const context = lines.slice(Math.max(0, i - 6), i + 1).join('\n')
        if (!context.includes('单边 border 例外')) {
          violations.push(`${relative(SRC_DIR, file)}:${i + 1}: ${lines[i].trim()}`)
        }
      }
    }
    expect(violations).toEqual([])
  })

  it('uses functional style without ES6 class declarations in frontend/src', () => {
    const files = walkFiles(SRC_DIR, ['.ts', '.tsx'])
    const classDecls: string[] = []
    const re = /^\s*(?:export\s+)?class\s+\w+/
    for (const file of files) {
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue
      const lines = readFileSync(file, 'utf8').split('\n')
      lines.forEach((line, idx) => {
        if (re.test(line)) {
          classDecls.push(`${relative(SRC_DIR, file)}:${idx + 1}: ${line.trim()}`)
        }
      })
    }
    expect(classDecls).toEqual([])
  })
})
