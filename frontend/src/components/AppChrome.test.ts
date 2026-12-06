import { describe, expect, it } from 'vitest'
import { pickAssetForPlatform } from './AppChrome'

describe('pickAssetForPlatform', () => {
  const assets = [
    { name: 'DataRecovery-v2.8.54-linux-amd64.tar.gz', size: 10 },
    { name: 'DataRecovery-v2.8.54-windows-amd64.exe', size: 20 },
    { name: 'DataRecovery-v2.8.54-darwin-arm64.dmg', size: 30 },
  ]

  it('picks platform-matching release asset', () => {
    expect(pickAssetForPlatform(assets, 'windows')?.name).toContain('windows-amd64')
    expect(pickAssetForPlatform(assets, 'darwin')?.name).toContain('darwin')
    expect(pickAssetForPlatform(assets, 'linux')?.name).toContain('linux-amd64')
  })

  it('falls back to first asset for unknown platform and null for empty list', () => {
    expect(pickAssetForPlatform(assets, 'freebsd')?.name).toBe(assets[0].name)
    expect(pickAssetForPlatform([], 'windows')).toBeNull()
    expect(pickAssetForPlatform(undefined, 'windows')).toBeNull()
  })
})
