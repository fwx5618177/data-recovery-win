import React from 'react'
import { Server, Usb, ChevronRight, Activity } from 'lucide-react'
import { extractDriveShortCode, formatDriveCapacity, type BackendDrive } from '../../drive-adapters'
import type { Locale } from '../../catalog'
import { getThemeTokens, type ResolvedTheme } from '../../theme'

export interface PhysicalDiskCardProps {
  drive: BackendDrive
  isSelected: boolean
  resolvedTheme: ResolvedTheme
  locale: Locale
  onClick: () => void
  onOpenSmart: (drive: BackendDrive) => void
}

export function PhysicalDiskCard({
  drive,
  isSelected,
  resolvedTheme,
  locale,
  onClick,
  onOpenSmart,
}: PhysicalDiskCardProps) {
  const tk = getThemeTokens(resolvedTheme)
  const isEn = locale === 'en'
  const shortCode = extractDriveShortCode(drive)
  const capacity = formatDriveCapacity(drive)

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
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 8,
          gap: 8,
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
            {drive.isRemovable ? <Usb size={14} /> : <Server size={14} />}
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

        <span
          style={{
            fontSize: 9,
            fontWeight: 600,
            padding: '2px 6px',
            borderRadius: 4,
            flexShrink: 0,
            background: drive.isRemovable
              ? tk.isDark
                ? 'rgba(251, 191, 36, 0.14)'
                : '#fef3c7'
              : tk.isDark
                ? 'rgba(74, 222, 128, 0.14)'
                : '#dcfce7',
            color: drive.isRemovable
              ? tk.isDark
                ? '#fbbf24'
                : '#b45309'
              : tk.isDark
                ? '#4ade80'
                : '#15803d',
          }}
        >
          {drive.isRemovable ? (isEn ? 'Removable' : '可移动') : isEn ? 'Physical' : '物理盘'}
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }}>
        {[
          [isEn ? 'Capacity' : '磁盘容量', capacity],
          [isEn ? 'Device Path' : '设备路径', drive.path],
          [
            isEn ? 'File System' : '文件系统',
            drive.fileSystem || (isEn ? 'Whole Disk' : '整盘 / 多分区'),
          ],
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
                fontFamily:
                  label.includes('路径') || label.includes('Path') ? 'var(--font-mono)' : 'inherit',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={val}
            >
              {val}
            </span>
          </div>
        ))}
      </div>

      <div style={{ marginTop: 'auto', paddingTop: 8, boxShadow: `inset 0 1px 0 0 ${tk.divider}` }}>
        <button
          style={{
            width: '100%',
            height: 24,
            borderRadius: 5,
            fontSize: 10,
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            background: tk.buttonGhostBg,
            color: tk.accent,
            border: tk.isDark ? `1px solid ${tk.accentBorder}` : 'none',
          }}
          onClick={(e) => {
            e.stopPropagation()
            onOpenSmart(drive)
          }}
        >
          <Activity size={11} />
          <span>{isEn ? 'Inspect S.M.A.R.T.' : '查看 S.M.A.R.T 数据'}</span>
          <ChevronRight size={10} />
        </button>
      </div>
    </div>
  )
}
