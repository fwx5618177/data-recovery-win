import React, { useEffect, useMemo, useState } from 'react'
import {
  Layers,
  Link2,
  ArrowLeft,
  RefreshCw,
  Settings,
  Disc,
  AlertTriangle,
  Lock,
  Info,
  HardDrive,
  KeyRound,
} from 'lucide-react'
import {
  getCategoryById,
  getToolById,
  type CategoryId,
  type DiskToolMode,
  type Locale,
  type ScanMode,
} from '../catalog'
import {
  extractDriveShortCode,
  formatDriveCapacity,
  partitionDrives,
  type BackendDrive,
} from '../drive-adapters'
import { DiskCard } from '../components/tool/DiskCard'
import { PhysicalDiskCard } from '../components/tool/PhysicalDiskCard'
import { BitLockerUnlockModal } from '../components/tool/BitLockerUnlockModal'
import { getElevationHint } from './HomePage'
import { getThemeTokens, type ResolvedTheme } from '../theme'

export interface ToolPageProps {
  resolvedTheme: ResolvedTheme
  locale: Locale
  categoryId: CategoryId | null
  toolId: string | null
  drives: BackendDrive[]
  isLoadingDrives: boolean
  selectedDrive: BackendDrive | null
  isAdmin: boolean
  platform: string
  encryptedVolumes: any[]
  shadows: any[]
  wailsApp: any
  onBackToCategory: () => void
  onSelectDrive: (drive: BackendDrive | null) => void
  onRefreshDrives: () => void
  onOpenMultiDisk: () => void
  onOpenImageFile: () => void
  onOpenSmartModal: (drive: BackendDrive) => void
  onStartScan: (drive: BackendDrive, mode: ScanMode, includeDeletedPartitions: boolean) => void
  onRunDiskTool: (diskMode: DiskToolMode, drive: BackendDrive) => void
  onScanShadow: (shadow: any) => void
  isRequestingElevation?: boolean
  onRequestElevation: () => void
  onOpenPermissionSettings: () => void
  onUnlockBitLocker: (vol: any, recoveryKey: string) => void
  onUnlockBitLockerMemory: (vol: any, memImagePath: string) => void
  onOpenEncryptedVolumeModal?: (
    kind: 'veracrypt' | 'luks' | 'filevault',
    drivePath: string,
    offsetHex: string,
  ) => void
}

export function ToolPage({
  resolvedTheme,
  locale,
  categoryId,
  toolId,
  drives,
  isLoadingDrives,
  selectedDrive,
  isAdmin,
  platform,
  encryptedVolumes,
  shadows,
  wailsApp,
  onBackToCategory,
  onSelectDrive,
  onRefreshDrives,
  onOpenMultiDisk,
  onOpenImageFile,
  onOpenSmartModal,
  onStartScan,
  onRunDiskTool,
  onScanShadow,
  isRequestingElevation,
  onRequestElevation,
  onOpenPermissionSettings,
  onUnlockBitLocker,
  onUnlockBitLockerMemory,
  onOpenEncryptedVolumeModal,
}: ToolPageProps) {
  const tk = getThemeTokens(resolvedTheme)
  const isEn = locale === 'en'
  const category = getCategoryById(categoryId)
  const tool = getToolById(toolId)

  const diskTarget = tool?.target.kind === 'disk' ? tool.target : undefined
  const diskMode: DiskToolMode = diskTarget?.diskMode ?? 'scan'

  const { logical, physical, placeholders } = useMemo(() => partitionDrives(drives), [drives])

  const [showPhysical, setShowPhysical] = useState<boolean>(() => {
    if (diskTarget?.preferPhysical) return true
    return logical.length === 0 && physical.length > 0
  })
  const [scanMode, setScanMode] = useState<ScanMode>(diskTarget?.scanMode ?? 'full')
  const [includeDeleted, setIncludeDeleted] = useState<boolean>(
    Boolean(diskTarget?.includeDeletedPartitions),
  )
  const [unlockingVolume, setUnlockingVolume] = useState<any>(null)

  useEffect(() => {
    if (diskTarget?.scanMode) setScanMode(diskTarget.scanMode)
    setIncludeDeleted(Boolean(diskTarget?.includeDeletedPartitions))
    if (diskTarget?.preferPhysical) {
      setShowPhysical(true)
    } else if (logical.length === 0 && physical.length > 0) {
      setShowPhysical(true)
    }
  }, [
    toolId,
    diskTarget?.scanMode,
    diskTarget?.includeDeletedPartitions,
    diskTarget?.preferPhysical,
    logical.length,
    physical.length,
  ])

  const displayedDrives = useMemo(() => {
    const base = showPhysical
      ? physical.length > 0
        ? physical
        : logical
      : logical.length > 0
        ? logical
        : physical
    if (diskTarget?.preferRemovable) {
      return [...base].sort(
        (a, b) => Number(Boolean(b.isRemovable)) - Number(Boolean(a.isRemovable)),
      )
    }
    return base
  }, [showPhysical, physical, logical, diskTarget?.preferRemovable])

  const primaryActionLabel = useMemo(() => {
    switch (diskMode) {
      case 'smart':
        return isEn ? 'Inspect S.M.A.R.T.' : '查看 S.M.A.R.T. 报告'
      case 'dump':
        return isEn ? 'Create .img Dump' : '配置整盘镜像 Dump'
      case 'gpt':
        return isEn ? 'Check Backup GPT' : '读取 GPT 备份表'
      case 'sed':
        return isEn ? 'Check SED OPAL' : '检测 SED 锁定状态'
      case 'apfs':
        return isEn ? 'Scan APFS Snapshots' : '扫描 APFS 快照'
      case 'bitlocker':
        return isEn ? 'Unlock & Scan BitLocker' : '解锁并扫描 BitLocker'
      default:
        return isEn ? 'Start Scan' : '开始扫描'
    }
  }, [diskMode, isEn])

  const handlePrimaryAction = () => {
    if (!selectedDrive) return
    if (diskMode === 'bitlocker') {
      const matched = encryptedVolumes.find(
        (v) => v?.path && v.path.toLowerCase() === selectedDrive.path.toLowerCase(),
      )
      setUnlockingVolume(
        matched || {
          path: selectedDrive.path,
          name: selectedDrive.name || selectedDrive.path,
          kind: 'bitlocker',
        },
      )
      return
    }
    if (diskMode === 'scan') {
      onStartScan(selectedDrive, scanMode, includeDeleted)
    } else {
      onRunDiskTool(diskMode, selectedDrive)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Header */}
      <div
        style={{
          padding: '10px 20px',
          background: tk.headerBg,
          boxShadow: `inset 0 -1px 0 0 ${tk.divider}`,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ fontSize: 14, fontWeight: 700, color: tk.textPrimary, margin: 0 }}>
            {tool ? tool.name[locale] : isEn ? 'Disk Recovery' : '工具操作'}
          </h1>
          <p style={{ fontSize: 11, color: tk.textSecondary, margin: '2px 0 0' }}>
            {category?.name[locale]} ·{' '}
            {isEn ? 'Select a target disk or partition' : '选择需要操作的磁盘分区或物理硬盘'}
          </p>
        </div>

        <button
          onClick={onBackToCategory}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 11,
            fontWeight: 500,
            padding: '5px 12px',
            borderRadius: 6,
            background: tk.buttonGhostBg,
            color: tk.accent,
            border: `1px solid ${tk.accentBorder}`,
          }}
        >
          <ArrowLeft size={12} />
          <span>{isEn ? 'Back to Tools' : '返回工具列表'}</span>
        </button>
      </div>

      {/* Toolbar */}
      <div
        style={{
          padding: '8px 20px',
          boxShadow: `inset 0 -1px 0 0 ${tk.divider}`,
          background: tk.toolbarBg,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Layers size={12} style={{ color: tk.accent }} />
            <span style={{ fontSize: 12, fontWeight: 600, color: tk.textPrimary }}>
              {isEn ? 'Select Disk' : '选择硬盘'}
            </span>
          </div>

          {/* Physical disk toggle switch */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 11, color: tk.textSecondary }}>
              {isEn ? `Physical Disks (${physical.length})` : `显示物理盘 (${physical.length})`}
            </span>
            <button
              role="switch"
              aria-checked={showPhysical}
              onClick={() => {
                setShowPhysical((v) => !v)
                onSelectDrive(null)
              }}
              style={{
                width: 32,
                height: 17,
                borderRadius: 9,
                background: showPhysical ? tk.accent : tk.isDark ? '#2d3a52' : '#cbd5e1',
                position: 'relative',
                flexShrink: 0,
                transition: 'background 150ms ease',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  top: 2.5,
                  left: 2.5,
                  width: 12,
                  height: 12,
                  borderRadius: '50%',
                  background: '#ffffff',
                  transition: 'transform 160ms ease',
                  transform: showPhysical ? 'translateX(15px)' : 'none',
                }}
              />
            </button>
          </div>

          {/* Scan mode selector (for scan tools) */}
          {diskMode === 'scan' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  background: tk.pillBg,
                  borderRadius: 6,
                  padding: 2,
                  gap: 2,
                }}
              >
                {(
                  [
                    { id: 'full', label: isEn ? 'Full' : '完整' },
                    { id: 'quick', label: isEn ? 'Quick' : '快速' },
                    { id: 'deep', label: isEn ? 'Deep' : '深度' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setScanMode(m.id)}
                    style={{
                      fontSize: 10,
                      fontWeight: scanMode === m.id ? 600 : 400,
                      padding: '2px 8px',
                      borderRadius: 4,
                      background: scanMode === m.id ? tk.accentSoft : 'transparent',
                      color: scanMode === m.id ? tk.accent : tk.textSecondary,
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  fontSize: 10,
                  color: tk.textSecondary,
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={includeDeleted}
                  onChange={(e) => setIncludeDeleted(e.target.checked)}
                />
                <span>{isEn ? 'Deleted Partitions' : '搜寻丢失分区'}</span>
              </label>
            </div>
          )}
        </div>

        {/* Right toolbar actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            onClick={onOpenImageFile}
            style={{
              color: tk.textSecondary,
              fontSize: 11,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <Disc size={11} />
            <span>{isEn ? 'Open Image' : '扫描镜像 (.img)'}</span>
          </button>

          <button
            onClick={onOpenMultiDisk}
            style={{
              color: tk.accent,
              fontSize: 11,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              fontWeight: 500,
            }}
          >
            <Link2 size={11} />
            <span>{isEn ? 'Multi-Disk Scan' : '同时扫描多个硬盘'}</span>
          </button>

          <button
            onClick={onRefreshDrives}
            disabled={isLoadingDrives}
            style={{
              color: tk.textSecondary,
              fontSize: 11,
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <RefreshCw
              size={11}
              style={{ animation: isLoadingDrives ? 'drm-spin 1s linear infinite' : 'none' }}
            />
            <span>{isEn ? 'Refresh' : '刷新'}</span>
          </button>
        </div>
      </div>

      {/* Scrollable Disk Workspace */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '14px 20px' }}>
        {!isAdmin && (
          <div className="banner banner--warning" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} className="banner__icon" />
            <div className="banner__content">
              <div className="banner__title">
                {isEn ? 'Elevation Required for Raw Disks' : '扫描真实磁盘需要管理员 / root 权限'}
              </div>
              <div className="banner__text">{getElevationHint(platform, locale)}</div>
            </div>
            <div className="banner__actions">
              <button
                className="btn btn--primary btn--sm"
                onClick={onRequestElevation}
                disabled={isRequestingElevation}
              >
                <KeyRound size={12} />
                <span>
                  {isRequestingElevation
                    ? isEn
                      ? 'Authorizing…'
                      : '正在请求授权…'
                    : isEn
                      ? 'Authorize & Relaunch'
                      : '打开权限授权'}
                </span>
              </button>
              {platform === 'darwin' && (
                <button className="btn btn--sm" onClick={onOpenPermissionSettings}>
                  <Settings size={12} />
                  <span>{isEn ? 'Full Disk Access' : '完全磁盘访问设置'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Disk Cards Grid */}
        {displayedDrives.length === 0 && placeholders.length === 0 ? (
          <div
            style={{
              padding: '44px 20px',
              textAlign: 'center',
              background: tk.cardBg,
              border: `1px solid ${tk.cardBorder}`,
              borderRadius: 10,
              color: tk.textSecondary,
            }}
          >
            <HardDrive size={36} style={{ opacity: 0.35, marginBottom: 10 }} />
            <div style={{ fontSize: 13, fontWeight: 600, color: tk.textPrimary }}>
              {isLoadingDrives
                ? isEn
                  ? 'Scanning connected disks…'
                  : '正在读取磁盘列表…'
                : isEn
                  ? 'No disks detected'
                  : '未检测到可用磁盘'}
            </div>
            <div style={{ fontSize: 11, marginTop: 4 }}>
              {isEn
                ? 'Connect a drive and click Refresh, or open a .img disk image file.'
                : '请确认磁盘已连接并点击刷新，或直接点击右上角「扫描镜像 (.img)」。'}
            </div>
          </div>
        ) : (
          <div className={showPhysical ? 'drm-phys-grid' : 'drm-disk-grid'}>
            {placeholders.map((d) => (
              <DiskCard
                key={d.path}
                drive={d}
                isSelected={false}
                resolvedTheme={resolvedTheme}
                locale={locale}
                onClick={() => {}}
              />
            ))}
            {displayedDrives.map((d) =>
              showPhysical ? (
                <PhysicalDiskCard
                  key={d.path}
                  drive={d}
                  isSelected={selectedDrive?.path === d.path}
                  resolvedTheme={resolvedTheme}
                  locale={locale}
                  onClick={() => onSelectDrive(selectedDrive?.path === d.path ? null : d)}
                  onOpenSmart={onOpenSmartModal}
                />
              ) : (
                <DiskCard
                  key={d.path}
                  drive={d}
                  isSelected={selectedDrive?.path === d.path}
                  resolvedTheme={resolvedTheme}
                  locale={locale}
                  onClick={() => onSelectDrive(selectedDrive?.path === d.path ? null : d)}
                />
              ),
            )}
          </div>
        )}

        {/* Encrypted Volumes Alert (BitLocker / FileVault / APFS) */}
        {encryptedVolumes.length > 0 && (
          <div
            className="banner banner--warning"
            style={{
              marginTop: 14,
              flexDirection: 'column',
              alignItems: 'stretch',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Lock size={16} className="banner__icon" />
              <div className="banner__title">发现 {encryptedVolumes.length} 个加密 / 特殊卷</div>
            </div>
            <div className="banner__text" style={{ marginBottom: 8 }}>
              支持对 BitLocker、VeraCrypt、LUKS 与 FileVault 加密卷进行内存透明解密扫描。
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {encryptedVolumes.map((v, i) => (
                <div
                  key={`${v.drivePath}-${v.offset}-${i}`}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 7,
                    background: tk.cardBg,
                    border: `1px solid ${tk.cardBorder}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: tk.textPrimary }}>
                      {String(v.kind || 'Encrypted').toUpperCase()}
                      {v.name ? ` · ${v.name}` : ''}
                    </div>
                    <div
                      style={{
                        fontSize: 10,
                        color: tk.textSecondary,
                        fontFamily: 'var(--font-mono)',
                      }}
                    >
                      {v.drivePath} @ 0x{Number(v.offset || 0).toString(16)}
                      {v.note ? ` · ${v.note}` : ''}
                    </div>
                  </div>
                  {v.kind === 'bitlocker' ? (
                    <button
                      className="btn btn--sm btn--primary"
                      onClick={() => setUnlockingVolume(v)}
                    >
                      <Lock size={12} /> 解锁并扫描
                    </button>
                  ) : (
                    onOpenEncryptedVolumeModal && (
                      <button
                        className="btn btn--sm btn--primary"
                        onClick={() => {
                          const rawKind = String(v.kind || '').toLowerCase()
                          const modalKind = rawKind.includes('luks')
                            ? 'luks'
                            : rawKind.includes('filevault') || rawKind.includes('apfs')
                              ? 'filevault'
                              : 'veracrypt'
                          onOpenEncryptedVolumeModal(
                            modalKind,
                            v.drivePath || selectedDrive?.path || '',
                            Number(v.offset || 0).toString(16),
                          )
                        }}
                      >
                        <Lock size={12} /> 解锁并扫描
                      </button>
                    )
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Windows VSS Shadow Copies */}
        {shadows.length > 0 && (
          <div
            className="banner banner--success"
            style={{
              marginTop: 14,
              flexDirection: 'column',
              alignItems: 'stretch',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Info size={16} className="banner__icon" />
              <div className="banner__title">
                发现 {shadows.length} 个 Volume Shadow Copy 卷影副本
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
              {shadows.map((s) => (
                <div
                  key={s.id || s.devicePath}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 7,
                    background: tk.cardBg,
                    border: `1px solid ${tk.cardBorder}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 11,
                        fontFamily: 'var(--font-mono)',
                        color: tk.textPrimary,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {s.devicePath}
                    </div>
                    <div style={{ fontSize: 10, color: tk.textSecondary }}>
                      {s.createdAt ? new Date(s.createdAt).toLocaleString() : '创建时间未知'}
                      {s.originalVolume ? ` · 来源 ${s.originalVolume}` : ''}
                    </div>
                  </div>
                  <button
                    className="btn btn--sm btn--primary"
                    disabled={!isAdmin}
                    onClick={() => onScanShadow(s)}
                  >
                    扫描此快照
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Action Bar */}
      {selectedDrive && (
        <div
          style={{
            padding: '10px 20px',
            boxShadow: `inset 0 1px 0 0 ${tk.divider}`,
            background: tk.headerBg,
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ fontSize: 11, color: tk.textSecondary, minWidth: 0 }}>
            <span style={{ color: tk.textPrimary, fontWeight: 600 }}>
              {isEn ? 'Selected: ' : '已选：'}
              {extractDriveShortCode(selectedDrive)}
            </span>
            {' · '}
            {formatDriveCapacity(selectedDrive)}
            {selectedDrive.fileSystem ? ` · ${selectedDrive.fileSystem}` : ''}
            {' · '}
            <span style={{ fontFamily: 'var(--font-mono)' }}>{selectedDrive.path}</span>
          </div>

          <button
            onClick={handlePrimaryAction}
            disabled={!isAdmin && (diskMode === 'scan' || diskMode === 'bitlocker')}
            style={{
              padding: '7px 22px',
              borderRadius: 7,
              fontSize: 12,
              fontWeight: 700,
              background: tk.buttonPrimaryBg,
              color: tk.buttonPrimaryText,
              boxShadow: tk.accentGlow,
              opacity: !isAdmin && (diskMode === 'scan' || diskMode === 'bitlocker') ? 0.5 : 1,
              cursor:
                !isAdmin && (diskMode === 'scan' || diskMode === 'bitlocker')
                  ? 'not-allowed'
                  : 'pointer',
              flexShrink: 0,
            }}
          >
            {primaryActionLabel}
          </button>
        </div>
      )}

      {/* BitLocker Unlock Modal */}
      {unlockingVolume && (
        <BitLockerUnlockModal
          volume={unlockingVolume}
          wailsApp={wailsApp}
          onCancel={() => setUnlockingVolume(null)}
          onSubmit={(mode, val) => {
            const v = unlockingVolume
            setUnlockingVolume(null)
            if (mode === 'memory') {
              onUnlockBitLockerMemory(v, val)
            } else {
              onUnlockBitLocker(v, val)
            }
          }}
        />
      )}
    </div>
  )
}
