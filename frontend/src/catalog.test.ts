import { describe, expect, it } from 'vitest'
import {
  CATEGORIES,
  TOOLS,
  getCategoryById,
  getToolById,
  getToolsByCategory,
  searchTools,
} from './catalog'

describe('catalog', () => {
  it('defines 6 categories and populates every category with at least one tool', () => {
    expect(CATEGORIES).toHaveLength(6)
    for (const cat of CATEGORIES) {
      expect(getCategoryById(cat.id)).toBeDefined()
      expect(getToolsByCategory(cat.id).length).toBeGreaterThan(0)
    }
  })

  it('ensures all tool IDs are unique and lookup works', () => {
    const ids = new Set<string>()
    for (const tool of TOOLS) {
      expect(ids.has(tool.id)).toBe(false)
      ids.add(tool.id)
      expect(getToolById(tool.id)).toBe(tool)
      expect(tool.name.zh.trim().length).toBeGreaterThan(0)
      expect(tool.name.en.trim().length).toBeGreaterThan(0)
      expect(tool.description.zh.trim().length).toBeGreaterThan(0)
      expect(tool.description.en.trim().length).toBeGreaterThan(0)
    }
  })

  it('includes advanced backend capabilities in catalog', () => {
    expect(getToolById('forensic-encrypted-unlock')?.target).toEqual({
      kind: 'modal',
      modalId: 'encrypted-volume',
    })
    expect(getToolById('local-raid-detect')?.target).toEqual({
      kind: 'modal',
      modalId: 'raid-assemble',
    })
    expect(getToolById('local-bad-sectors')?.target).toEqual({
      kind: 'action',
      actionId: 'bad-sectors',
    })
    expect(getToolById('remote-mounted-images')?.target).toEqual({
      kind: 'action',
      actionId: 'mounted-remote-images',
    })
    expect(getToolById('backup-unschedule')?.target).toEqual({
      kind: 'action',
      actionId: 'unschedule-backup',
    })
  })

  it('searches across zh and en names/descriptions cleanly', () => {
    expect(searchTools('', 'zh')).toHaveLength(TOOLS.length)
    expect(searchTools('BitLocker', 'zh').some((t) => t.id === 'forensic-bitlocker')).toBe(true)
    expect(searchTools('VeraCrypt', 'zh').some((t) => t.id === 'forensic-encrypted-unlock')).toBe(
      true,
    )
    expect(searchTools('LUKS', 'en').some((t) => t.id === 'forensic-encrypted-unlock')).toBe(true)
    expect(searchTools('SMART', 'en').some((t) => t.id === 'local-smart')).toBe(true)
    expect(searchTools('S.M.A.R.T.', 'zh').some((t) => t.id === 'local-smart')).toBe(true)
    expect(searchTools('SMB', 'zh').some((t) => t.id === 'remote-nas-smb')).toBe(true)
    expect(searchTools('nonexistent-xyz-tool', 'en')).toHaveLength(0)
  })
})
