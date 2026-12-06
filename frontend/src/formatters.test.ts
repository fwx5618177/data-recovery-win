import { describe, expect, it } from 'vitest'
import {
  clampPercent,
  formatConfidence,
  formatDuration,
  formatPath,
  formatSize,
  formatSpeed,
} from './formatters'

describe('formatters', () => {
  it('formats byte sizes cleanly across units', () => {
    expect(formatSize(0)).toBe('0 B')
    expect(formatSize(-10)).toBe('0 B')
    expect(formatSize(Number.NaN)).toBe('0 B')
    expect(formatSize(512)).toBe('512 B')
    expect(formatSize(1024)).toBe('1.0 KB')
    expect(formatSize(1024 * 1024 * 2.5)).toBe('2.5 MB')
    expect(formatSize(1024 ** 3 * 3)).toBe('3.0 GB')
    expect(formatSize(1024 ** 4)).toBe('1.0 TB')
  })

  it('formats durations across seconds, minutes, and hours', () => {
    expect(formatDuration(null)).toBe('--')
    expect(formatDuration('')).toBe('--')
    expect(formatDuration(-5)).toBe('--')
    expect(formatDuration('12s')).toBe('12s')
    expect(formatDuration(12.34)).toBe('12.3 秒')
    expect(formatDuration(125)).toBe('2 分 5 秒')
    expect(formatDuration(3665)).toBe('1 小时 1 分')
  })

  it('clamps percentages and normalizes confidence values', () => {
    expect(clampPercent(-5)).toBe(0)
    expect(clampPercent(42.5)).toBe(42.5)
    expect(clampPercent(150)).toBe(100)
    expect(clampPercent(Number.NaN)).toBe(0)

    expect(formatConfidence(0.876)).toBe(88)
    expect(formatConfidence(92.4)).toBe(92)
    expect(formatConfidence(1.5)).toBe(2)
    expect(formatConfidence(Number.NaN)).toBe(0)
  })

  it('formats transfer speeds', () => {
    expect(formatSpeed(0)).toBe('0 B/s')
    expect(formatSpeed(-1)).toBe('0 B/s')
    expect(formatSpeed(10 * 1024 * 1024)).toBe('10.0 MB/s')
  })

  it('formats recovered file paths with sensible fallbacks', () => {
    expect(formatPath({ originalPath: 'C:\\Users\\a.jpg' })).toBe('C:\\Users\\a.jpg')
    expect(formatPath({ path: '/tmp/a.jpg' })).toBe('/tmp/a.jpg')
    expect(formatPath({ source: 'carver', description: 'JPEG 图像' })).toBe('JPEG 图像')
    expect(formatPath({ source: 'carver', validationMsg: '有效头部' })).toBe('有效头部')
    expect(formatPath({})).toBe('原始路径不可用')
    expect(formatPath(null)).toBe('原始路径不可用')
  })
})
