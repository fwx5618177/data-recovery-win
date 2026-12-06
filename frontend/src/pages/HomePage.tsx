import React from 'react'
import {
  HardDrive,
  Server,
  Archive,
  Plug,
  Fingerprint,
  Wrench,
  ArrowRight,
  KeyRound,
  Settings,
  ShieldCheck,
  Disc,
  Layers,
  RefreshCw,
  AlertTriangle,
  Info,
  Cloud,
  Smartphone,
  Camera,
  Network,
  Usb,
  Clock,
} from 'lucide-react'
import {
  CATEGORIES,
  getToolsByCategory,
  type CategoryId,
  type Locale,
  type ModalId,
} from '../catalog'
import { extractDriveShortCode, formatDriveCapacity, type BackendDrive } from '../drive-adapters'
import { formatSize } from '../formatters'
import { getThemeTokens, type ResolvedTheme } from '../theme'

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  HardDrive: <HardDrive size={18} />,
  Server: <Server size={18} />,
  Archive: <Archive size={18} />,
  Plug: <Plug size={18} />,
  Fingerprint: <Fingerprint size={18} />,
  Wrench: <Wrench size={18} />,
}

const COLOR_PALETTE: Record<
  string,
  { bg: string; text: string; darkBg: string; darkText: string }
> = {
  blue: { bg: '#dbeafe', text: '#1d4ed8', darkBg: 'rgba(59, 130, 246, 0.14)', darkText: '#60a5fa' },
  green: { bg: '#dcfce7', text: '#15803d', darkBg: 'rgba(34, 197, 94, 0.14)', darkText: '#4ade80' },
  amber: {
    bg: '#fef3c7',
    text: '#b45309',
    darkBg: 'rgba(251, 191, 36, 0.14)',
    darkText: '#fbbf24',
  },
  purple: {
    bg: '#ede9fe',
    text: '#6d28d9',
    darkBg: 'rgba(139, 92, 246, 0.14)',
    darkText: '#a78bfa',
  },
  red: { bg: '#fee2e2', text: '#b91c1c', darkBg: 'rgba(239, 68, 68, 0.14)', darkText: '#f87171' },
  slate: {
    bg: '#f1f5f9',
    text: '#475569',
    darkBg: 'rgba(100, 116, 139, 0.14)',
    darkText: '#94a3b8',
  },
}

export function getElevationHint(platform: string, locale: Locale): string {
  if (locale === 'en') {
    if (platform === 'darwin') {
      return 'Restart with sudo in Terminal to access raw disks, or drag a .img disk image directly.'
    }
    if (platform === 'linux') {
      return 'Restart with sudo or add your user to the disk group to read raw block devices.'
    }
    return 'Please relaunch as Administrator (UAC) to scan raw physical disks. Disk image files work without elevation.'
  }
  switch (platform) {
    case 'darwin':
      return '如需扫描真实物理盘，请点击右侧按钮进行管理员提权或在系统设置开启「完全磁盘访问权限」；扫描 .img 镜像文件免提权。'
    case 'linux':
      return '如需扫描真实物理盘，请点击右侧按钮提权，或使用 sudo / 加入 disk 组；扫描 .img 镜像文件无需 root 权限。'
    default:
      return '如需读取磁盘原始扇区，请点击右侧按钮通过 UAC 以管理员身份重启；扫描 .img 镜像文件无需管理员权限。'
  }
}

export interface HomePageProps {
  resolvedTheme: ResolvedTheme
  locale: Locale
  drives: BackendDrive[]
  isLoadingDrives: boolean
  driveLoadError: string
  isAdmin: boolean
  platform: string
  pendingSession: any
  shadowsCount: number
  onSelectCategory: (id: CategoryId) => void
  onSelectDriveAndOpenTool: (drive: BackendDrive) => void
  onOpenImageFile: () => void
  onOpenModal: (modal: ModalId) => void
  onRefreshDrives: () => void
  isRequestingElevation?: boolean
  onRequestElevation: () => void
  onOpenPermissionSettings: () => void
  onRestoreSession: () => void
  onDiscardSession: () => void
  onResumeScan: () => void
}

export function HomePage({
  resolvedTheme,
  locale,
  drives,
  isLoadingDrives,
  driveLoadError,
  isAdmin,
  platform,
  pendingSession,
  shadowsCount,
  onSelectCategory,
  onSelectDriveAndOpenTool,
  onOpenImageFile,
  onOpenModal,
  onRefreshDrives,
  isRequestingElevation,
  onRequestElevation,
  onOpenPermissionSettings,
  onRestoreSession,
  onDiscardSession,
  onResumeScan,
}: HomePageProps) {
  const tk = getThemeTokens(resolvedTheme)
  const isEn = locale === 'en'
  const sectionLabel = tk.isDark ? 'rgba(0, 212, 255, 0.58)' : tk.isLight ? '#2563eb' : '#6b7280'

  const realDrives = drives.filter((d) => d.driveType !== 'dev-placeholder')

  const quickSources: {
    id: string
    icon: React.ReactNode
    title: string
    subtitle: string
    onClick: () => void
  }[] = [
    {
      id: 'image',
      icon: <Disc size={14} />,
      title: isEn ? 'Scan Disk Image (.img/.dd/.vhd)' : '打开磁盘镜像文件扫描',
      subtitle: isEn
        ? 'Read-only, no admin required · Drag & drop supported'
        : '免管理员权限 · 支持直接拖入窗口',
      onClick: onOpenImageFile,
    },
    {
      id: 'cloud',
      icon: <Cloud size={14} />,
      title: isEn ? 'Cloud & iOS/Android Backups' : '云盘同步根与手机备份',
      subtitle: isEn
        ? 'iCloud / OneDrive / Drive / iTunes'
        : 'iCloud / OneDrive / Google Drive / iTunes',
      onClick: () => onOpenModal('cloud'),
    },
    {
      id: 'adb',
      icon: <Smartphone size={14} />,
      title: isEn ? 'Android USB Direct (ADB)' : 'Android 手机直连拉取 (ADB)',
      subtitle: isEn ? 'Pull directories & scan without root' : '免 Root 拉取相册与文档目录扫描',
      onClick: () => onOpenModal('adb-pull'),
    },
    {
      id: 'nas',
      icon: <Network size={14} />,
      title: isEn ? 'NAS Share Scan (SMB / NFS)' : '局域网 NAS 共享扫描 (SMB)',
      subtitle: isEn ? 'mDNS auto-discovery + direct scan' : 'mDNS 自动发现 + SMB/NFS 直连恢复',
      onClick: () => onOpenModal('nas-smb'),
    },
    {
      id: 'ptp',
      icon: <Camera size={14} />,
      title: isEn ? 'Digital Camera Photos (PTP)' : '数码相机照片拉取 (PTP)',
      subtitle: isEn ? 'Pull RAW & JPEG via gphoto2' : 'gphoto2 直连拉取照片与 RAW 扫描',
      onClick: () => onOpenModal('ptp-camera'),
    },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px 20px' }}>
        {/* Top Hero / Offline Read-Only Banner (replaces mock ad slot cleanly) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            padding: '14px 18px',
            borderRadius: 10,
            background: tk.isDark
              ? 'linear-gradient(135deg, rgba(0, 212, 255, 0.11) 0%, #14182b 65%)'
              : tk.isLight
                ? 'linear-gradient(135deg, #eff6ff 0%, #ffffff 70%)'
                : 'linear-gradient(135deg, #eef4ff 0%, #ffffff 70%)',
            border: `1px solid ${tk.accentBorder}`,
            marginBottom: 14,
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 11,
              background: tk.accentSoft,
              border: `1px solid ${tk.accentBorder}`,
              color: tk.accent,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <ShieldCheck size={22} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: tk.textPrimary }}>
              {isEn
                ? 'Offline Read-Only Recovery & Forensics Engine'
                : '离线只读数据恢复与取证工作台'}
            </div>
            <div style={{ fontSize: 11, color: tk.textSecondary, marginTop: 3 }}>
              {isEn
                ? 'Zero writes to source disks · Drag .img/.raw/.dd/.vhd onto the window anytime to start scanning.'
                : '源盘严格只读保护、零数据上传 · 可随时将 .img / .raw / .dd / .vhd 镜像拖入窗口立即扫描。'}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <button
              onClick={onOpenImageFile}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 13px',
                borderRadius: 7,
                fontSize: 11,
                fontWeight: 600,
                background: tk.buttonPrimaryBg,
                color: tk.buttonPrimaryText,
                boxShadow: tk.accentGlow,
              }}
            >
              <Disc size={13} />
              <span>{isEn ? 'Open Image' : '打开磁盘镜像'}</span>
            </button>
            <button
              onClick={() => onOpenModal('multi-disk-scan')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 12px',
                borderRadius: 7,
                fontSize: 11,
                fontWeight: 600,
                background: tk.buttonGhostBg,
                color: tk.accent,
                border: `1px solid ${tk.accentBorder}`,
              }}
            >
              <Layers size={13} />
              <span>{isEn ? 'Multi-Disk' : '多盘并行'}</span>
            </button>
          </div>
        </div>

        {/* Elevation / Pending Session / Error Alerts */}
        {!isAdmin && (
          <div className="banner banner--warning" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} className="banner__icon" />
            <div className="banner__content">
              <div className="banner__title">
                {isEn ? 'Running Without Raw Disk Privileges' : '当前未获取磁盘原始读写权限'}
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

        {pendingSession && (
          <div className="banner banner--info" style={{ marginBottom: 12 }}>
            <Info size={16} className="banner__icon" />
            <div className="banner__content">
              <div className="banner__title">
                {isEn ? 'Unfinished Scan Session Detected' : '发现上次扫描会话'}
              </div>
              <div className="banner__text">
                {isEn ? 'Source: ' : '上次扫描 '}
                <b>{pendingSession.driveLabel || pendingSession.drivePath}</b>
                {pendingSession.completed
                  ? isEn
                    ? ' (completed)'
                    : ' 已完成'
                  : isEn
                    ? ' (interrupted)'
                    : ' 被中断'}
                ，{isEn ? 'collected ' : '已收集 '}
                {(pendingSession.files?.length || 0).toLocaleString()} {isEn ? 'files' : '个文件'}（
                {formatSize(pendingSession.progress?.bytesScanned || 0)}）
              </div>
            </div>
            <div className="banner__actions">
              <button className="btn btn--primary btn--sm" onClick={onRestoreSession}>
                {isEn ? 'Restore List' : '恢复文件列表'}
              </button>
              {pendingSession.carverResumeOffset > 0 && (
                <button className="btn btn--sm" onClick={onResumeScan}>
                  {isEn ? 'Resume Scan' : '断点续扫'}
                </button>
              )}
              <button className="btn btn--sm btn--ghost" onClick={onDiscardSession}>
                {isEn ? 'Discard' : '丢弃'}
              </button>
            </div>
          </div>
        )}

        {driveLoadError && (
          <div className="banner banner--danger" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} className="banner__icon" />
            <div className="banner__content">
              <div className="banner__title">
                {isEn ? 'Failed to List Drives' : '读取磁盘列表失败'}
              </div>
              <div className="banner__text" style={{ whiteSpace: 'pre-wrap' }}>
                {driveLoadError}
              </div>
            </div>
            <div className="banner__actions">
              <button className="btn btn--sm" onClick={onRefreshDrives}>
                <RefreshCw size={13} /> {isEn ? 'Retry' : '重试'}
              </button>
            </div>
          </div>
        )}

        {/* Quick access: 6 Categories */}
        <div style={{ marginBottom: 16 }}>
          <SectionLabel color={sectionLabel}>
            {isEn ? 'Quick Access Categories' : '快速入口'}
          </SectionLabel>
          <div className="drm-cat-grid" style={{ marginTop: 8 }}>
            {CATEGORIES.map((cat) => {
              const pal = COLOR_PALETTE[cat.colorKey] || COLOR_PALETTE.slate
              const count = getToolsByCategory(cat.id).length
              return (
                <button
                  key={cat.id}
                  className="drm-card-interactive"
                  onClick={() => onSelectCategory(cat.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 11,
                    padding: '11px 12px',
                    background: tk.cardBg,
                    border: `1px solid ${tk.cardBorder}`,
                    borderRadius: 8,
                    textAlign: 'left',
                    boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
                  }}
                >
                  <span
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 8,
                      background: tk.isDark ? pal.darkBg : pal.bg,
                      color: tk.isDark ? pal.darkText : pal.text,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {CATEGORY_ICONS[cat.iconName]}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: tk.textPrimary }}>
                      {cat.name[locale]}
                    </div>
                    <div style={{ fontSize: 10, color: tk.textSecondary, marginTop: 2 }}>
                      {isEn ? `${count} tools` : `${count} 个工具`}
                    </div>
                  </div>
                  <ArrowRight size={13} style={{ color: tk.textSecondary, opacity: 0.55 }} />
                </button>
              )
            })}
          </div>
        </div>

        {/* Bottom two-column section */}
        <div className="drm-two-col">
          {/* Left: Quick recovery sources & session info */}
          <div
            style={{
              background: tk.cardBg,
              border: `1px solid ${tk.cardBorder}`,
              borderRadius: 8,
              overflow: 'hidden',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
            }}
          >
            <div
              style={{
                padding: '10px 14px 8px',
                boxShadow: `inset 0 -1px 0 0 ${tk.divider}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <SectionLabel color={sectionLabel}>
                {isEn ? 'Other Recovery Sources' : '其他恢复来源快捷入口'}
              </SectionLabel>
              {shadowsCount > 0 && (
                <span
                  style={{
                    fontSize: 9,
                    fontWeight: 600,
                    padding: '1px 6px',
                    borderRadius: 4,
                    background: tk.isDark ? 'rgba(74, 222, 128, 0.14)' : '#dcfce7',
                    color: tk.isDark ? '#4ade80' : '#15803d',
                  }}
                >
                  VSS {shadowsCount}
                </span>
              )}
            </div>
            {quickSources.map((src, idx) => (
              <button
                key={src.id}
                onClick={src.onClick}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '9px 14px',
                  textAlign: 'left',
                  boxShadow:
                    idx < quickSources.length - 1 ? `inset 0 -1px 0 0 ${tk.divider}` : 'none',
                }}
              >
                <span
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 6,
                    background: tk.accentSoft,
                    color: tk.accent,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {src.icon}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 11, fontWeight: 600, color: tk.textPrimary }}>
                    {src.title}
                  </div>
                  <div
                    style={{
                      fontSize: 10,
                      color: tk.textSecondary,
                      marginTop: 1,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {src.subtitle}
                  </div>
                </div>
                <ArrowRight size={12} style={{ color: tk.textMuted, flexShrink: 0 }} />
              </button>
            ))}
          </div>

          {/* Right: Live Disk Overview */}
          <div
            style={{
              background: tk.cardBg,
              border: `1px solid ${tk.cardBorder}`,
              borderRadius: 8,
              overflow: 'hidden',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div
              style={{
                padding: '10px 14px 8px',
                boxShadow: `inset 0 -1px 0 0 ${tk.divider}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <SectionLabel color={sectionLabel}>
                {isEn
                  ? `Connected Disks (${realDrives.length})`
                  : `本机磁盘概览（${realDrives.length}）`}
              </SectionLabel>
              <button
                onClick={onRefreshDrives}
                disabled={isLoadingDrives}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: 10,
                  color: tk.accent,
                  fontWeight: 500,
                }}
              >
                <RefreshCw
                  size={10}
                  style={{ animation: isLoadingDrives ? 'drm-spin 1s linear infinite' : 'none' }}
                />
                <span>{isEn ? 'Refresh' : '刷新'}</span>
              </button>
            </div>

            <div style={{ flex: 1 }}>
              {realDrives.length === 0 ? (
                <div
                  style={{
                    padding: '28px 16px',
                    textAlign: 'center',
                    fontSize: 11,
                    color: tk.textSecondary,
                  }}
                >
                  <Clock size={18} style={{ opacity: 0.4, marginBottom: 6 }} />
                  <div>
                    {isLoadingDrives
                      ? isEn
                        ? 'Enumerating drives…'
                        : '正在探测本机磁盘…'
                      : isEn
                        ? 'No raw disks detected. Try elevated mode or open a .img disk image.'
                        : '未探测到可直接扫描的磁盘，可提权重启或直接打开 .img 磁盘镜像。'}
                  </div>
                </div>
              ) : (
                realDrives.slice(0, 6).map((drive, idx) => (
                  <button
                    key={drive.path}
                    onClick={() => onSelectDriveAndOpenTool(drive)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '9px 14px',
                      textAlign: 'left',
                      boxShadow:
                        idx < Math.min(realDrives.length, 6) - 1
                          ? `inset 0 -1px 0 0 ${tk.divider}`
                          : 'none',
                    }}
                  >
                    <span
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 6,
                        background: tk.pillBg,
                        color: tk.accent,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {drive.isRemovable ? <Usb size={13} /> : <HardDrive size={13} />}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            color: tk.textPrimary,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {extractDriveShortCode(drive)} {drive.name ? `· ${drive.name}` : ''}
                        </span>
                        {drive.isRemovable && (
                          <span
                            style={{
                              fontSize: 9,
                              padding: '0 4px',
                              borderRadius: 3,
                              background: tk.isDark ? 'rgba(251, 191, 36, 0.14)' : '#fef3c7',
                              color: tk.isDark ? '#fbbf24' : '#b45309',
                              flexShrink: 0,
                            }}
                          >
                            USB
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          fontSize: 10,
                          color: tk.textSecondary,
                          fontFamily: 'var(--font-mono)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {drive.path}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ fontSize: 11, fontWeight: 600, color: tk.textPrimary }}>
                        {formatDriveCapacity(drive)}
                      </div>
                      <div style={{ fontSize: 9, color: tk.textSecondary }}>
                        {drive.fileSystem || (drive.driveType === 'physical' ? '物理盘' : '分区')}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function SectionLabel({ children, color }: { children: React.ReactNode; color: string }) {
  return (
    <div
      style={{
        fontSize: 10,
        fontWeight: 700,
        color,
        letterSpacing: '0.07em',
        textTransform: 'uppercase',
      }}
    >
      {children}
    </div>
  )
}
