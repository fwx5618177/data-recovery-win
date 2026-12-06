import React from 'react'
import { HardDrive, Usb, AlertTriangle } from 'lucide-react'
import { extractDriveShortCode, formatDriveCapacity, type BackendDrive } from '../../drive-adapters'
import type { Locale } from '../../catalog'
import { getThemeTokens, type ResolvedTheme } from '../../theme'

export interface DiskCardProps {
  drive: BackendDrive
  isSelected: boolean
  resolvedTheme: ResolvedTheme
  locale: Locale
  onClick: () => void
}

export function DiskCard({ drive, isSelected, resolvedTheme, locale, onClick }: DiskCardProps) {
  const tk = getThemeTokens(resolvedTheme)
  const isEn = locale === 'en'

  if (drive.driveType === 'dev-placeholder') {
    return (
      <div
        aria-disabled="true"
        style={{
          borderRadius: 8,
          padding: '10px 12px',
          background: tk.cardBg,
          border: `1px dashed ${tk.cardBorder}`,
          opacity: 0.85,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <div
            style={{
              width: 26,
              height: 26,
              borderRadius: 6,
              background: tk.isDark ? 'rgba(251, 191, 36, 0.14)' : '#fef3c7',
              color: tk.isDark ? '#fbbf24' : '#b45309',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <AlertTriangle size={13} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: tk.textPrimary }}>
              {isEn ? 'DEV Mode Placeholder' : 'DEV 模式：物理盘枚举已跳过'}
            </div>
            <div style={{ fontSize: 10, color: tk.textSecondary }}>
              {isEn ? 'Drag a .img file to test' : '可拖入 .img 镜像或使用 make dev-elevated'}
            </div>
          </div>
        </div>
      </div>
    )
  }

  const shortCode = extractDriveShortCode(drive)
  const capacity = formatDriveCapacity(drive)
  const fsLabel = drive.fileSystem || (isEn ? 'RAW / Unknown' : '未知 / RAW')
  const typeLabel = drive.isRemovable
    ? isEn
      ? 'Removable'
      : '可移动设备'
    : drive.driveType === 'physical'
      ? isEn
        ? 'Physical'
        : '物理磁盘'
      : isEn
        ? 'Logical'
        : '逻辑分区'

  return (
    <div
      className="drm-card-interactive"
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onClick()
        }
      }}
      style={{
        borderRadius: 8,
        padding: '10px 12px',
        cursor: 'pointer',
        background: tk.cardBg,
        border: isSelected ? `1.5px solid ${tk.accent}` : `1px solid ${tk.cardBorder}`,
        boxShadow: isSelected ? tk.accentGlow : '0 1px 3px rgba(0, 0, 0, 0.04)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: 6,
              background: tk.isDark ? 'rgba(0, 212, 255, 0.11)' : '#eef2ff',
              color: tk.accent,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {drive.isRemovable ? <Usb size={14} /> : <HardDrive size={14} />}
          </div>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: tk.accent,
                lineHeight: 1.2,
                fontFamily: tk.isDark ? 'var(--font-mono)' : 'inherit',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={shortCode}
            >
              {shortCode}
            </div>
            <div
              style={{
                fontSize: 10,
                color: tk.textSecondary,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={drive.name || drive.path}
            >
              {drive.name || drive.path}
            </div>
          </div>
        </div>
        {isSelected && (
          <span
            style={{
              width: 17,
              height: 17,
              borderRadius: '50%',
              background: tk.accent,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 10,
              color: tk.buttonPrimaryText,
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            ✓
          </span>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {[
          [isEn ? 'Capacity' : '分区容量', capacity],
          [isEn ? 'File System' : '文件系统', fsLabel],
          [isEn ? 'Type' : '设备类型', typeLabel],
        ].map(([label, val]) => (
          <div
            key={label}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span style={{ fontSize: 10, color: tk.textSecondary, flexShrink: 0 }}>{label}</span>
            <span
              style={{
                fontSize: 10,
                color: tk.textPrimary,
                fontWeight: 500,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {val}
            </span>
          </div>
        ))}
      </div>

      <div
        style={{
          marginTop: 8,
          paddingTop: 6,
          boxShadow: `inset 0 1px 0 0 ${tk.divider}`,
          fontSize: 9,
          color: tk.textMuted,
          fontFamily: 'var(--font-mono)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
        title={drive.path}
      >
        {drive.path}
      </div>
    </div>
  )
}
