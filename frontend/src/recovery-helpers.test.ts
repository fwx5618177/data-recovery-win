import { describe, expect, it } from 'vitest'
import {
  bucketCounts,
  bucketFiles,
  buildFallbackScanResult,
  buildPathTree,
  confidenceTier,
  countByCategory,
  countBySource,
  countHighPriority,
  countSystemFiles,
  filterFiles,
  isCancellationError,
  isHighPriorityRecovery,
  isSystemFile,
  mergeFileIntoIndex,
  normalizeRecoveryCompletion,
  parseAdvancedQuery,
  recoveryScore,
  sufficiencyOf,
} from './recovery-helpers'

describe('recovery-helpers', () => {
  it('parses advanced search queries across size, type, ext, deleted, source, path, and plain text', () => {
    const sample = {
      fileName: 'vacation.jpg',
      originalPath: 'Users/alice/Pictures/vacation.jpg',
      size: 5 * 1024 * 1024,
      category: 'image',
      extension: 'jpg',
      isDeleted: true,
      source: 'ntfs',
    }
    expect(
      parseAdvancedQuery(
        'size:>1MB type:image ext:jpg deleted:yes source:ntfs path:alice vacation',
      )(sample),
    ).toBe(true)
    expect(parseAdvancedQuery('size:<1MB')(sample)).toBe(false)
    expect(parseAdvancedQuery('deleted:no')(sample)).toBe(false)
    expect(parseAdvancedQuery('type:document')(sample)).toBe(false)
    expect(parseAdvancedQuery('')(sample)).toBe(true)
  })

  it('excludes Windows.old from system files while filtering normal Windows system files', () => {
    expect(isSystemFile({ extension: 'dll', originalPath: 'Windows/System32/a.dll' })).toBe(true)
    expect(isSystemFile({ extension: 'txt', originalPath: 'Windows/Logs/a.txt' })).toBe(true)
    expect(
      isSystemFile({ extension: 'jpg', originalPath: 'Windows.old/Users/bob/photo.jpg' }),
    ).toBe(false)
    expect(isSystemFile({ extension: 'dll', originalPath: 'Windows.old/Windows/a.dll' })).toBe(
      false,
    )
    expect(isSystemFile({ extension: 'pdf', originalPath: 'Users/bob/report.pdf' })).toBe(false)
  })

  it('identifies high-priority user recovery candidates', () => {
    const files = [
      { originalPath: 'Windows.old\\Users\\alice\\doc.docx' },
      { originalPath: '/Users/alice/Desktop/notes.txt' },
      { originalPath: 'Windows/System32/cmd.exe' },
    ]
    expect(isHighPriorityRecovery(files[0])).toBe(true)
    expect(isHighPriorityRecovery(files[1])).toBe(true)
    expect(isHighPriorityRecovery(files[2])).toBe(false)
    expect(countHighPriority(files)).toBe(2)
  })

  it('maps confidence values to 4 user-readable tiers', () => {
    expect(confidenceTier({ confidence: 0.9, isValid: true }).key).toBe('high')
    expect(confidenceTier({ confidence: 0.7, isValid: true }).key).toBe('medium')
    expect(confidenceTier({ confidence: 0.4, isValid: true }).key).toBe('partial')
    expect(confidenceTier({ confidence: 0.1, isValid: true }).key).toBe('low')
    expect(confidenceTier({ confidence: 0.95, isValid: false }).key).toBe('low')
  })

  it('buckets files by priority and sorts each bucket by recoveryScore descending', () => {
    const nowIso = new Date().toISOString()
    const files = [
      { id: 'sys', extension: 'dll', originalPath: 'Windows/System32/x.dll', category: 'other' },
      {
        id: 'winold',
        originalPath: 'Windows.old/Users/a/1.jpg',
        category: 'image',
        confidence: 0.9,
      },
      {
        id: 'desk',
        originalPath: 'Users/a/Desktop/notes.txt',
        category: 'document',
        confidence: 0.8,
      },
      { id: 'photo-low', originalPath: 'DCIM/a.jpg', category: 'image', confidence: 0.5 },
      { id: 'photo-hi', originalPath: 'DCIM/b.jpg', category: 'image', confidence: 0.95 },
      { id: 'doc', originalPath: 'Work/plan.pdf', category: 'document', confidence: 0.85 },
      { id: 'recent', originalPath: 'Clips/v.mp4', category: 'video', modifiedTime: nowIso },
      {
        id: 'other',
        originalPath: 'Archive/old.zip',
        category: 'archive',
        modifiedTime: '2020-01-01T00:00:00Z',
      },
    ]
    const buckets = bucketFiles(files)
    const counts = bucketCounts(buckets)
    expect(counts).toEqual({
      windowsOld: 1,
      desktop: 1,
      photos: 2,
      documents: 1,
      recent: 1,
      other: 1,
    })
    expect(buckets.photos.map((f) => f.id)).toEqual(['photo-hi', 'photo-low'])
    expect(countSystemFiles(files)).toBe(1)
  })

  it('builds a directory path tree from flat file list', () => {
    const tree = buildPathTree([
      { id: '1', originalPath: 'Users/alice/docs/a.pdf' },
      { id: '2', originalPath: 'Users/alice/docs/b.pdf' },
      { id: '3', fileName: 'root.txt' },
    ])
    expect(tree.files.map((f) => f.id)).toEqual(['3'])
    expect(tree.children.Users.children.alice.children.docs.files.map((f) => f.id)).toEqual([
      '1',
      '2',
    ])
  })

  it('filters files by keyword, category, source, validity, and hideSystemFiles', () => {
    const files = [
      {
        id: '1',
        fileName: 'a.jpg',
        category: 'image',
        source: 'ntfs',
        isValid: true,
        extension: 'jpg',
      },
      {
        id: '2',
        fileName: 'b.dll',
        category: 'other',
        source: 'ntfs',
        isValid: true,
        extension: 'dll',
      },
      {
        id: '3',
        fileName: 'c.pdf',
        category: 'document',
        source: 'carver',
        isValid: false,
        extension: 'pdf',
      },
    ]
    expect(filterFiles(files, { hideSystemFiles: true }).map((f) => f.id)).toEqual(['1', '3'])
    expect(
      filterFiles(files, { categories: new Set(['image']), validity: 'valid' }).map((f) => f.id),
    ).toEqual(['1'])
    expect(
      filterFiles(files, { sources: new Set(['carver']), keyword: 'c.pdf' }).map((f) => f.id),
    ).toEqual(['3'])
    expect(countByCategory(files)).toEqual({ image: 1, other: 1, document: 1 })
    expect(countBySource(files)).toEqual({ ntfs: 2, carver: 1 })
  })

  it('handles index merging, cancellation errors, recovery normalization, and disk sufficiency', () => {
    const idx = new Map<string, any>()
    mergeFileIntoIndex(idx, { id: 'f1', fileName: 'a.jpg', size: 10 })
    mergeFileIntoIndex(idx, { id: 'f1', isValid: true })
    expect(idx.get('f1')).toEqual({ id: 'f1', fileName: 'a.jpg', size: 10, isValid: true })

    expect(isCancellationError('context canceled')).toBe(true)
    expect(isCancellationError('用户已取消')).toBe(true)
    expect(isCancellationError('disk I/O error')).toBe(false)

    const norm = normalizeRecoveryCompletion({
      Succeeded: 5,
      Partial: 1,
      Failed: 2,
      Total: 8,
      BytesWritten: 4096,
    })
    expect(norm).toMatchObject({ success: 5, partial: 1, failed: 2, total: 8, bytesWritten: 4096 })

    const fallback = buildFallbackScanResult([{ category: 'image' }, { category: 'image' }], {
      bytesScanned: 100,
    })
    expect(fallback.stats).toEqual({ image: 2 })
    expect(fallback.totalScanned).toBe(100)

    expect(recoveryScore({ confidence: 0.8 })).toBe(80)
    expect(recoveryScore({ isValid: true })).toBe(72)
    expect(recoveryScore({ isValid: false })).toBe(30)
    expect(recoveryScore({})).toBe(45)

    const GB = 1024 ** 3
    expect(sufficiencyOf(0, 10 * GB)).toBe('unknown')
    expect(sufficiencyOf(5 * GB, 4 * GB)).toBe('short')
    expect(sufficiencyOf(5 * GB, 5.5 * GB)).toBe('tight')
    expect(sufficiencyOf(5 * GB, 10 * GB)).toBe('ample')
  })
})
