import { describe, expect, it } from 'vitest'
import {
  adaptSmartHealth,
  extractDriveShortCode,
  formatDriveCapacity,
  partitionDrives,
} from './drive-adapters'

describe('drive-adapters', () => {
  it('partitions logical, physical, and dev-placeholder drives cleanly', () => {
    const res = partitionDrives([
      { path: 'C:\\', name: 'OS', driveType: 'logical' },
      { path: '/dev/disk0', name: 'Apple SSD', driveType: 'physical' },
      { path: '/dev/mock0', name: 'Placeholder', driveType: 'dev-placeholder' },
      { path: '/Volumes/Data', name: 'Data' },
    ])
    expect(res.logical).toHaveLength(2)
    expect(res.physical).toHaveLength(1)
    expect(res.placeholders).toHaveLength(1)
  })

  it('extracts concise short codes across Windows, macOS, and Linux device paths', () => {
    expect(extractDriveShortCode({ path: 'C:\\' })).toBe('C:/')
    expect(extractDriveShortCode({ path: '\\\\.\\PhysicalDrive2' })).toBe('磁盘 2')
    expect(extractDriveShortCode({ path: '/dev/rdisk2s1' })).toBe('rdisk2s1')
    expect(extractDriveShortCode({ path: '/dev/nvme0n1p2' })).toBe('nvme0n1p2')
    expect(extractDriveShortCode({ path: '', name: 'My Backup' })).toBe('My Backup')
  })

  it('formats drive capacity preferring backend sizeHuman and falling back to bytes', () => {
    expect(formatDriveCapacity({ path: 'C:\\', sizeHuman: '500 GB', size: 123 })).toBe('500 GB')
    expect(formatDriveCapacity({ path: 'D:\\', size: 1024 * 1024 * 1024 })).toContain('1')
    expect(formatDriveCapacity({ path: 'E:\\' })).toBe('需授权读取')
    expect(formatDriveCapacity({ path: '/dev/disk0', size: 0, sizeHuman: '0 B' })).toBe(
      '需授权读取',
    )
  })

  it('adapts SMART health states: unavailable, NVMe-blocked, ok, warning, critical', () => {
    const unavail = adaptSmartHealth(null, 'Disk 0')
    expect(unavail.available).toBe(false)
    expect(unavail.healthSeverity).toBe('unavailable')
    expect(unavail.isNVMeBlocked).toBe(false)

    const nvmeBlocked = adaptSmartHealth(
      { available: false, healthy: false, source: 'nvme-ioctl-blocked' },
      'Apple NVMe',
    )
    expect(nvmeBlocked.available).toBe(false)
    expect(nvmeBlocked.isNVMeBlocked).toBe(true)

    const ok = adaptSmartHealth(
      {
        available: true,
        healthy: true,
        model: 'Samsung 990 PRO',
        temperature: 38,
        powerOnHours: 1200,
        reallocated: 0,
        pendingSectors: 0,
        uncorrectableErrors: 0,
      },
      'disk0',
    )
    expect(ok.available).toBe(true)
    expect(ok.healthSeverity).toBe('ok')
    expect(ok.healthLabel).toBe('良好')
    expect(ok.metrics.length).toBeGreaterThan(0)

    const warn = adaptSmartHealth(
      {
        available: true,
        healthy: true,
        temperature: 58,
        reallocated: 2,
        pendingSectors: 0,
        uncorrectableErrors: 0,
      },
      'disk1',
    )
    expect(warn.healthSeverity).toBe('warning')
    expect(warn.healthLabel).toBe('警告')

    const crit = adaptSmartHealth(
      {
        available: true,
        healthy: false,
        temperature: 68,
        reallocated: 12,
        pendingSectors: 4,
        uncorrectableErrors: 1,
      },
      'disk2',
    )
    expect(crit.healthSeverity).toBe('critical')
    expect(crit.healthLabel).toBe('危险')
  })
})
