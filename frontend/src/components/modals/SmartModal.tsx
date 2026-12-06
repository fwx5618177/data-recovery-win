import React, { useEffect, useState } from 'react'
import { X, Thermometer, Clock, Activity, RefreshCw, AlertTriangle } from 'lucide-react'
import {
  adaptSmartHealth,
  extractDriveShortCode,
  type BackendDrive,
  type SmartReportModel,
} from '../../drive-adapters'
import type { Locale } from '../../catalog'
import { getThemeTokens, type ResolvedTheme } from '../../theme'

export interface SmartModalProps {
  drive: BackendDrive | null
  wailsApp: any
  resolvedTheme: ResolvedTheme
  locale: Locale
  onClose: () => void
}

const STATUS_STYLE = {
  ok: { bg: '#dcfce7', text: '#15803d', darkBg: 'rgba(74, 222, 128, 0.14)', darkText: '#4ade80' },
  warning: {
    bg: '#fef3c7',
    text: '#b45309',
    darkBg: 'rgba(251, 191, 36, 0.14)',
    darkText: '#fbbf24',
  },
  critical: {
    bg: '#fee2e2',
    text: '#b91c1c',
    darkBg: 'rgba(248, 113, 113, 0.14)',
    darkText: '#f87171',
  },
  unavailable: {
    bg: '#f1f5f9',
    text: '#475569',
    darkBg: 'rgba(148, 163, 184, 0.14)',
    darkText: '#94a3b8',
  },
}

export function SmartModal({ drive, wailsApp, resolvedTheme, locale, onClose }: SmartModalProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [report, setReport] = useState<SmartReportModel | null>(null)
  const tk = getThemeTokens(resolvedTheme)
  const isEn = locale === 'en'

  useEffect(() => {
    if (!drive) return
    let cancelled = false
    setLoading(true)
    setError('')
    setReport(null)

    ;(async () => {
      try {
        const res = await wailsApp?.QueryDiskHealth?.(drive.path)
        if (cancelled) return
        setReport(adaptSmartHealth(res, drive.name || drive.path))
      } catch (err: any) {
        if (cancelled) return
        setError(String(err?.message || err || '查询 S.M.A.R.T. 失败'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [drive, wailsApp])

  if (!drive) return null

  const badgeCol = report ? STATUS_STYLE[report.healthSeverity] : STATUS_STYLE.unavailable
  const rowAltBg = tk.isDark ? 'rgba(255, 255, 255, 0.02)' : '#fafafa'

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: tk.overlayBg,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 960,
        backdropFilter: 'blur(4px)',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '90%',
          maxWidth: 660,
          maxHeight: '84vh',
          borderRadius: 12,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          background: tk.modalBg,
          border: `1px solid ${tk.cardBorder}`,
          boxShadow: tk.isDark
            ? '0 24px 64px rgba(0, 0, 0, 0.68), 0 0 36px rgba(0, 212, 255, 0.1)'
            : '0 24px 64px rgba(0, 0, 0, 0.18)',
          animation: 'drm-modal-in 180ms ease both',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            flexShrink: 0,
            boxShadow: `inset 0 -1px 0 0 ${tk.divider}`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 8,
                background: tk.accentSoft,
                color: tk.accent,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Activity size={18} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 600, color: tk.textPrimary }}>
                {isEn ? 'S.M.A.R.T. Health Report' : 'S.M.A.R.T. 健康报告'}
              </div>
              <div
                style={{
                  fontSize: 11,
                  color: tk.textSecondary,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {extractDriveShortCode(drive)} · {report?.model || drive.name || drive.path}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {report && (
              <span
                style={{
                  padding: '3px 10px',
                  borderRadius: 999,
                  fontSize: 11,
                  fontWeight: 600,
                  background: tk.isDark ? badgeCol.darkBg : badgeCol.bg,
                  color: tk.isDark ? badgeCol.darkText : badgeCol.text,
                }}
              >
                {report.healthLabel}
              </span>
            )}
            <button
              onClick={onClose}
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                background: tk.pillBg,
                color: tk.textSecondary,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Body */}
        {loading && (
          <div
            style={{
              padding: '48px 20px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 10,
              color: tk.textSecondary,
              fontSize: 12,
            }}
          >
            <RefreshCw
              size={22}
              style={{ color: tk.accent, animation: 'drm-spin 1s linear infinite' }}
            />
            <span>
              {isEn
                ? 'Reading S.M.A.R.T. registers from device…'
                : '正在读取磁盘 S.M.A.R.T. 寄存器…'}
            </span>
          </div>
        )}

        {!loading && error && (
          <div style={{ padding: 20 }}>
            <div className="banner banner--danger" style={{ margin: 0 }}>
              <AlertTriangle size={18} className="banner__icon" />
              <div className="banner__content">
                <div className="banner__title">
                  {isEn ? 'S.M.A.R.T. Query Failed' : 'S.M.A.R.T. 查询失败'}
                </div>
                <div className="banner__text">{error}</div>
              </div>
            </div>
          </div>
        )}

        {!loading && !error && report && !report.available && (
          <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="banner banner--warning" style={{ margin: 0 }}>
              <AlertTriangle size={18} className="banner__icon" />
              <div className="banner__content">
                <div className="banner__title">
                  {report.isNVMeBlocked
                    ? 'S.M.A.R.T. 不可用（NVMe 驱动 / 权限受限）'
                    : 'S.M.A.R.T. 不可用（硬件桥接或设备限制）'}
                </div>
                <div className="banner__text" style={{ whiteSpace: 'pre-wrap' }}>
                  {report.notes}
                </div>
              </div>
            </div>
            {!report.isNVMeBlocked && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 8,
                  background: tk.cardBg,
                  border: `1px solid ${tk.cardBorder}`,
                  fontSize: 11,
                  color: tk.textSecondary,
                  lineHeight: 1.7,
                }}
              >
                <div style={{ fontWeight: 600, color: tk.textPrimary, marginBottom: 4 }}>
                  常见原因说明：
                </div>
                <div>· U 盘 / SD 卡 / USB 移动硬盘盒（USB-SATA 桥接芯片常不透传 SMART 指令）</div>
                <div>· 虚拟磁盘 / 镜像文件 / 网络盘（无物理 SMART 控制器）</div>
                <div style={{ marginTop: 6, color: tk.accent }}>
                  提示：不影响正常只读扫描与数据恢复，可直接返回选中磁盘开始扫描。
                </div>
              </div>
            )}
          </div>
        )}

        {!loading && !error && report && report.available && (
          <>
            {/* Summary strip */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 18,
                padding: '12px 18px',
                flexShrink: 0,
                boxShadow: `inset 0 -1px 0 0 ${tk.divider}`,
                background: tk.toolbarBg,
              }}
            >
              <StatChip
                icon={<Thermometer size={13} />}
                label={isEn ? 'Temperature' : '当前温度'}
                value={report.temperatureText}
                accent={tk.accent}
                textSecondary={tk.textSecondary}
                textPrimary={tk.textPrimary}
              />
              <div style={{ width: 1, height: 24, background: tk.divider }} />
              <StatChip
                icon={<Clock size={13} />}
                label={isEn ? 'Power-On Hours' : '累计通电'}
                value={report.powerOnText}
                accent={tk.accent}
                textSecondary={tk.textSecondary}
                textPrimary={tk.textPrimary}
              />
              <div style={{ width: 1, height: 24, background: tk.divider }} />
              <StatChip
                icon={<Activity size={13} />}
                label={isEn ? 'Source' : '读取通道'}
                value={`${report.source} · SN ${report.serial}`}
                accent={tk.accent}
                textSecondary={tk.textSecondary}
                textPrimary={tk.textPrimary}
              />
            </div>

            {/* Metrics table */}
            <div style={{ flex: 1, overflowY: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead
                  style={{
                    position: 'sticky',
                    top: 0,
                    background: tk.headerBg,
                    zIndex: 1,
                  }}
                >
                  <tr>
                    {[
                      'ID',
                      isEn ? 'Attribute' : '关键健康指标',
                      isEn ? 'Value' : '当前读数',
                      isEn ? 'Status' : '状态',
                    ].map((h) => (
                      <th
                        key={h}
                        style={{
                          padding: '9px 14px',
                          textAlign: 'left',
                          fontSize: 10,
                          fontWeight: 600,
                          color: tk.textSecondary,
                          boxShadow: `inset 0 -1px 0 0 ${tk.divider}`,
                          letterSpacing: '0.04em',
                          textTransform: 'uppercase',
                        }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.metrics.map((m, idx) => {
                    const st = STATUS_STYLE[m.status]
                    return (
                      <tr
                        key={m.id}
                        style={{
                          background: idx % 2 === 0 ? 'transparent' : rowAltBg,
                          boxShadow: `inset 0 -1px 0 0 ${tk.divider}`,
                        }}
                      >
                        <td
                          style={{
                            padding: '9px 14px',
                            fontSize: 11,
                            fontFamily: 'var(--font-mono)',
                            color: tk.textSecondary,
                          }}
                        >
                          {m.id}
                        </td>
                        <td style={{ padding: '9px 14px', fontSize: 12, color: tk.textPrimary }}>
                          {m.name}
                        </td>
                        <td
                          style={{
                            padding: '9px 14px',
                            fontSize: 11,
                            fontFamily: 'var(--font-mono)',
                            color: tk.textPrimary,
                          }}
                        >
                          {m.value}
                        </td>
                        <td style={{ padding: '9px 14px' }}>
                          <span
                            style={{
                              padding: '2px 7px',
                              borderRadius: 4,
                              fontSize: 10,
                              fontWeight: 600,
                              background: tk.isDark ? st.darkBg : st.bg,
                              color: tk.isDark ? st.darkText : st.text,
                            }}
                          >
                            {m.status === 'ok' ? '正常' : m.status === 'warning' ? '警告' : '危险'}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>

              {report.notes && (
                <div
                  style={{
                    padding: '12px 16px',
                    fontSize: 11,
                    color: tk.textSecondary,
                    lineHeight: 1.6,
                  }}
                >
                  {report.notes}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function StatChip({
  icon,
  label,
  value,
  accent,
  textSecondary,
  textPrimary,
}: {
  icon: React.ReactNode
  label: string
  value: string
  accent: string
  textSecondary: string
  textPrimary: string
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
      <span style={{ color: accent, display: 'flex' }}>{icon}</span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 10, color: textSecondary }}>{label}</div>
        <div
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: textPrimary,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {value}
        </div>
      </div>
    </div>
  )
}
