import React, { useState } from 'react'
import { X, Database, CheckCircle, RefreshCw } from 'lucide-react'
import type { Locale } from '../../catalog'
import { getThemeTokens, type ResolvedTheme } from '../../theme'
import { toast } from '../../toast'

export interface AboutModalProps {
  open: boolean
  wailsApp: any
  appVersion: string
  platform: string
  isAdmin: boolean
  resolvedTheme: ResolvedTheme
  locale: Locale
  onClose: () => void
  onUpdateFound?: (info: any) => void
}

const CAPABILITIES = [
  {
    label: '文件系统',
    items: 'NTFS / APFS / ext4 / FAT / exFAT / Btrfs / ZFS / HFS+ / F2FS / XFS / ReFS',
  },
  {
    label: '加密卷',
    items: 'BitLocker (48位恢复密钥 + TPM内存镜像) / VeraCrypt / LUKS1+2 / FileVault',
  },
  {
    label: 'RAID / 快照',
    items: 'RAID 0/1/5/6/10 · mdadm / LVM / Storage Spaces / Windows VSS / APFS Snapshots',
  },
  {
    label: '移动与远程',
    items: 'iOS 备份 / Android .ab / ADB / PTP 相机 / NAS SMB & NFSv3 / 主流云盘本地同步根',
  },
  {
    label: '数字取证',
    items: 'mactime 时间线 / DFXML / SHA-256 保管链 / NSRL 过滤 / VirusTotal 按需查询',
  },
]

export function AboutModal({
  open,
  wailsApp,
  appVersion,
  platform,
  isAdmin,
  resolvedTheme,
  locale,
  onClose,
  onUpdateFound,
}: AboutModalProps) {
  const [checking, setChecking] = useState(false)
  const [checkMsg, setCheckMsg] = useState('')
  const tk = getThemeTokens(resolvedTheme)
  const isEn = locale === 'en'

  if (!open) return null

  const handleCheckUpdate = async () => {
    if (!wailsApp?.CheckForUpdate) {
      toast.info(isEn ? 'Update check is only available in desktop app.' : '仅桌面端支持检查更新')
      return
    }
    setChecking(true)
    setCheckMsg('')
    try {
      const info = await wailsApp.CheckForUpdate()
      if (info?.hasUpdate) {
        setCheckMsg(
          isEn
            ? `New version available: ${info.latestVersion}`
            : `发现新版本：${info.latestVersion}`,
        )
        onUpdateFound?.(info)
      } else {
        setCheckMsg(isEn ? 'Data Recovery Master is up to date.' : '当前已是最新版本。')
      }
    } catch (err: any) {
      setCheckMsg(
        (isEn ? 'Check failed: ' : '检查更新失败：') + String(err?.message || err || '网络不可达'),
      )
    } finally {
      setChecking(false)
    }
  }

  const platformName =
    platform === 'darwin'
      ? 'macOS (Darwin)'
      : platform === 'windows'
        ? 'Windows'
        : platform === 'linux'
          ? 'Linux'
          : platform || 'Desktop'

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 940,
        background: tk.overlayBg,
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 560,
          maxWidth: '92%',
          maxHeight: '86vh',
          background: tk.modalBg,
          borderRadius: 12,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          border: `1px solid ${tk.cardBorder}`,
          boxShadow: tk.isDark
            ? '0 32px 80px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(0, 212, 255, 0.1)'
            : '0 24px 60px rgba(0, 0, 0, 0.18)',
          animation: 'drm-modal-in 180ms ease both',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px 12px',
            boxShadow: `inset 0 -1px 0 0 ${tk.divider}`,
            flexShrink: 0,
          }}
        >
          <h2 style={{ fontSize: 14, fontWeight: 600, color: tk.textPrimary, margin: 0 }}>
            {isEn ? 'About Data Recovery Master' : '关于软件'}
          </h2>
          <button
            onClick={onClose}
            style={{
              width: 26,
              height: 26,
              borderRadius: '50%',
              background: tk.pillBg,
              color: tk.textSecondary,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={13} />
          </button>
        </div>

        {/* Content */}
        <div style={{ overflowY: 'auto', padding: '16px 18px 20px' }}>
          {/* Brand card */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              padding: '14px 16px',
              background: tk.cardBg,
              border: `1px solid ${tk.cardBorder}`,
              borderRadius: 10,
              marginBottom: 12,
            }}
          >
            <div
              style={{
                width: 50,
                height: 50,
                borderRadius: 12,
                flexShrink: 0,
                background: tk.accentSoft,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Database size={24} style={{ color: tk.accent }} />
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: tk.textPrimary }}>
                {isEn ? 'Data Recovery Master' : '数据恢复大师'}
              </div>
              <div style={{ fontSize: 11, color: tk.textSecondary, marginTop: 2 }}>
                Go + Wails + React ·{' '}
                {isEn ? 'Offline Read-Only Engine' : '单二进制 · 离线只读安全引擎'}
              </div>
            </div>
          </div>

          {/* Version & update check */}
          <div
            style={{
              background: tk.cardBg,
              border: `1px solid ${tk.cardBorder}`,
              borderRadius: 10,
              padding: '12px 16px',
              marginBottom: 12,
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
            }}
          >
            <CheckCircle size={16} style={{ color: '#22c55e', flexShrink: 0, marginTop: 2 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: tk.textPrimary }}>
                {checkMsg || (isEn ? `Current Version: ${appVersion}` : `当前版本：${appVersion}`)}
              </div>
              <div style={{ fontSize: 11, color: tk.textSecondary, marginTop: 2 }}>
                {isEn
                  ? 'All scanning & decryption run strictly locally with zero telemetry.'
                  : '所有扫描与解密均在本机离线完成，除主动点击「检查更新」外零外网请求。'}
              </div>
            </div>
            <button
              onClick={handleCheckUpdate}
              disabled={checking}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11,
                fontWeight: 500,
                padding: '5px 10px',
                borderRadius: 6,
                background: tk.buttonGhostBg,
                color: tk.accent,
                border: `1px solid ${tk.accentBorder}`,
                flexShrink: 0,
              }}
            >
              <RefreshCw
                size={11}
                style={{ animation: checking ? 'drm-spin 1s linear infinite' : 'none' }}
              />
              <span>
                {checking ? (isEn ? 'Checking…' : '检查中…') : isEn ? 'Check Updates' : '检查更新'}
              </span>
            </button>
          </div>

          {/* Runtime Environment */}
          <div
            style={{
              background: tk.cardBg,
              border: `1px solid ${tk.cardBorder}`,
              borderRadius: 10,
              padding: '12px 16px',
              marginBottom: 12,
            }}
          >
            <div
              style={{
                fontSize: 10,
                fontWeight: 700,
                color: tk.textSecondary,
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
                marginBottom: 8,
              }}
            >
              {isEn ? 'Runtime Environment' : '运行环境'}
            </div>
            {[
              [isEn ? 'Platform' : '运行平台', platformName],
              [isEn ? 'App Version' : '引擎版本', appVersion || 'dev'],
              [
                isEn ? 'Privilege' : '磁盘原始读权限',
                isAdmin
                  ? isEn
                    ? 'Elevated (Admin / root)'
                    : '已提权（管理员 / root）'
                  : isEn
                    ? 'Standard User (Image files supported)'
                    : '普通权限（可扫描镜像文件）',
              ],
            ].map(([label, value]) => (
              <div
                key={label}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: 5,
                  gap: 12,
                }}
              >
                <span style={{ fontSize: 11, color: tk.textSecondary }}>{label}</span>
                <span
                  style={{
                    fontSize: 11,
                    color: tk.textPrimary,
                    fontWeight: 500,
                    fontFamily: 'var(--font-mono)',
                  }}
                >
                  {value}
                </span>
              </div>
            ))}
          </div>

          {/* Real Engine Capabilities */}
          <div
            style={{
              background: tk.cardBg,
              border: `1px solid ${tk.cardBorder}`,
              borderRadius: 10,
              padding: '12px 16px',
            }}
          >
            <div
              style={{
                fontSize: 10,
                fontWeight: 700,
                color: tk.textSecondary,
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
                marginBottom: 8,
              }}
            >
              {isEn ? 'Supported Engine Capabilities' : '支持的核心能力'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              {CAPABILITIES.map((c) => (
                <div key={c.label} style={{ fontSize: 11, lineHeight: 1.5 }}>
                  <span style={{ fontWeight: 600, color: tk.textPrimary }}>{c.label}：</span>
                  <span style={{ color: tk.textSecondary }}>{c.items}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
