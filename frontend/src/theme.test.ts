import { describe, expect, it } from 'vitest'
import { getThemeTokens, resolveTheme, setTheme, getTheme, getResolvedTheme } from './theme'

describe('theme', () => {
  it('resolves explicit dark / light / pro themes directly', () => {
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('pro', true)).toBe('pro')
  })

  it('resolves system theme according to prefersDark', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
  })

  it('returns distinct theme tokens for dark / light / pro', () => {
    const dark = getThemeTokens('dark')
    const light = getThemeTokens('light')
    const pro = getThemeTokens('pro')

    expect(dark.isDark).toBe(true)
    expect(dark.accent).toBe('#00d4ff')
    expect(light.isLight).toBe(true)
    expect(light.accent).toBe('#2563eb')
    expect(pro.isPro).toBe(true)
    expect(pro.accent).toBe('#1e6ff1')
  })

  it('updates current and resolved theme via setTheme', () => {
    const prev = getTheme()
    setTheme('pro')
    expect(getTheme()).toBe('pro')
    expect(getResolvedTheme()).toBe('pro')
    setTheme(prev)
  })
})
