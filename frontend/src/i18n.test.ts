import { describe, expect, it } from 'vitest'
import { AVAILABLE_LOCALES, getLocale, onLocaleChange, setLocale, t } from './i18n'

describe('i18n', () => {
  it('switches locales, interpolates variables, and falls back gracefully', () => {
    expect(AVAILABLE_LOCALES).toContain('zh')
    expect(AVAILABLE_LOCALES).toContain('en')

    // Normalize initial locale so test is independent of host navigator.language
    setLocale('zh')

    const seen: string[] = []
    const unsub = onLocaleChange((loc) => seen.push(loc))

    setLocale('en')
    expect(getLocale()).toBe('en')
    expect(t('app.title')).toBe('Data Recovery')

    setLocale('zh')
    expect(getLocale()).toBe('zh')
    expect(t('app.title')).toBe('数据恢复大师')
    expect(t('nonexistent.key')).toBe('nonexistent.key')

    // Invalid locale is ignored
    setLocale('xx-invalid')
    expect(getLocale()).toBe('zh')

    unsub()
    expect(seen).toEqual(['en', 'zh'])
  })
})
