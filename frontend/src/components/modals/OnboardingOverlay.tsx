import React, { useState } from 'react'
import {
  Database,
  ShieldCheck,
  HardDrive,
  Archive,
  Activity,
  ArrowRight,
  ArrowLeft,
  X,
  CheckCircle,
  Zap,
  Users,
  Building2,
  Search,
  Check,
  AlertTriangle,
} from 'lucide-react'
import type { Locale } from '../../catalog'
import { getThemeTokens, type ResolvedTheme } from '../../theme'

export interface OnboardingOverlayProps {
  open: boolean
  resolvedTheme: ResolvedTheme
  locale: Locale
  drivesCount: number
  isAdmin: boolean
  platform: string
  bridgeReady: boolean
  onDismiss: () => void
}

const USE_CASES = [
  {
    id: 'personal',
    title: '个人误删 / 格式化恢复',
    desc: '快速找回误删照片、文档、视频或 U 盘/SD 卡损坏数据。',
    icon: <Zap size={16} />,
  },
  {
    id: 'enterprise',
    title: '企业 NAS / 阵列与镜像恢复',
    desc: '连接 SMB/NFS 共享盘、检测 RAID 或对故障盘整盘转存镜像。',
    icon: <Building2 size={16} />,
  },
  {
    id: 'forensic',
    title: '数字取证与加密卷分析',
    desc: 'BitLocker 解锁、时间线、DFXML 与 SHA-256 证据保管链。',
    icon: <Search size={16} />,
  },
]

const FEATURES = [
  {
    icon: <HardDrive size={15} />,
    title: '多文件系统 + 深度雕刻',
    desc: '支持 NTFS / APFS / ext4 / FAT / exFAT / Btrfs / ZFS 与 200+ 文件签名。',
  },
  {
    icon: <ShieldCheck size={15} />,
    title: '源盘严格只读保护',
    desc: '全程离线运行、绝不写入源盘，支持先转存 .img 镜像再反复扫描。',
  },
  {
    icon: <Archive size={15} />,
    title: '远程 NAS / 云端与手机',
    desc: '内置 SMB / NFSv3、iOS/Android 备份、ADB/PTP 与主流云盘同步根扫描。',
  },
  {
    icon: <Activity size={15} />,
    title: '取证级完整性保障',
    desc: '支持 BitLocker 内存解密、S.M.A.R.T. 检测、时间线与保管链校验。',
  },
]

export function OnboardingOverlay({
  open,
  resolvedTheme,
  drivesCount,
  isAdmin,
  platform,
  bridgeReady,
  onDismiss,
}: OnboardingOverlayProps) {
  const [step, setStep] = useState(0)
  const [useCase, setUseCase] = useState<string | null>('personal')
  const tk = getThemeTokens(resolvedTheme)
  const TOTAL = 5

  if (!open) return null

  const isLast = step === TOTAL - 1
  const next = () => {
    if (step < TOTAL - 1) setStep((s) => s + 1)
    else onDismiss()
  }
  const prev = () => {
    if (step > 0) setStep((s) => s - 1)
  }

  const panelGrad = tk.isDark
    ? 'linear-gradient(160deg, #0d1530 0%, #091020 100%)'
    : tk.isLight
      ? 'linear-gradient(160deg, #1d4ed8 0%, #3730a3 100%)'
      : 'linear-gradient(160deg, #1e3a8a 0%, #1e40af 100%)'

  const envChecks = [
    {
      label: '本地恢复引擎连接',
      ok: bridgeReady,
      detail: bridgeReady ? 'Wails 运行时已连接' : '连接中…',
    },
    {
      label: '磁盘设备探测',
      ok: drivesCount > 0,
      detail:
        drivesCount > 0
          ? `已检测到 ${drivesCount} 个磁盘/分区`
          : '暂未检测到物理盘（可直接拖入 .img 镜像）',
    },
    {
      label: '磁盘原始读写权限',
      ok: isAdmin,
      detail: isAdmin ? '已具备管理员 / root 权限' : '当前为普通权限（扫真盘需提权，扫镜像免提权）',
    },
    {
      label: '运行平台识别',
      ok: Boolean(platform),
      detail: platform || 'Desktop',
    },
  ]

  return (
    <div
      onClick={onDismiss}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 960,
        background: tk.overlayBg,
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 700,
          maxWidth: '94%',
          background: tk.modalBg,
          borderRadius: 14,
          overflow: 'hidden',
          display: 'flex',
          border: `1px solid ${tk.cardBorder}`,
          boxShadow: tk.isDark
            ? '0 40px 100px rgba(0, 0, 0, 0.88), 0 0 0 1px rgba(0, 212, 255, 0.12)'
            : '0 32px 80px rgba(0, 0, 0, 0.25)',
          animation: 'drm-modal-in 240ms ease both',
        }}
      >
        {/* Left decorative panel */}
        <div
          style={{
            width: 232,
            flexShrink: 0,
            background: panelGrad,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '28px 20px',
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          {[170, 122, 76].map((r, i) => (
            <div
              key={r}
              style={{
                position: 'absolute',
                width: r * 2,
                height: r * 2,
                borderRadius: '50%',
                border: `1px solid rgba(255, 255, 255, ${0.06 - i * 0.015})`,
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
              }}
            />
          ))}

          <div
            style={{
              position: 'relative',
              zIndex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 18,
            }}
          >
            <StepVisual step={step} accent={tk.accent} />
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#ffffff' }}>
                {['欢迎使用', '核心能力', '使用场景', '环境检测', '准备完毕'][step]}
              </div>
              <div style={{ fontSize: 10, color: 'rgba(255, 255, 255, 0.55)', marginTop: 4 }}>
                {
                  [
                    '数据恢复大师',
                    '全面守护您的数据',
                    '按场景推荐入口',
                    '实时系统状态',
                    '开始安全恢复',
                  ][step]
                }
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {[0, 1, 2, 3, 4].map((i) => (
                <span
                  key={i}
                  style={{
                    width: i === step ? 18 : 6,
                    height: 6,
                    borderRadius: 3,
                    background: i === step ? tk.accent : 'rgba(255, 255, 255, 0.25)',
                    transition: 'all 250ms ease',
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Right content */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 440 }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '12px 14px 0' }}>
            <button
              onClick={onDismiss}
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

          <div style={{ flex: 1, overflowY: 'auto', padding: '6px 26px 16px' }}>
            {step === 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    color: tk.accent,
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                  }}
                >
                  初次使用引导
                </div>
                <h1
                  style={{
                    fontSize: 22,
                    fontWeight: 800,
                    color: tk.textPrimary,
                    margin: 0,
                    lineHeight: 1.3,
                  }}
                >
                  欢迎使用数据恢复大师
                </h1>
                <p style={{ fontSize: 12, color: tk.textSecondary, lineHeight: 1.7, margin: 0 }}>
                  本工具是一款完全离线运行的桌面级数据恢复与取证软件。所有扫描、文件雕刻与加密卷解密均在本机只读完成，绝不向源盘写入任何字节。
                </p>
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 8,
                    background: tk.accentSoft,
                    border: `1px solid ${tk.accentBorder}`,
                    fontSize: 11,
                    color: tk.textPrimary,
                    lineHeight: 1.6,
                  }}
                >
                  <strong>安全提示：</strong>
                  恢复文件时请务必选择与源盘不同的目标磁盘或移动硬盘，避免覆盖尚未恢复的扇区。
                </div>
              </div>
            )}

            {step === 1 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: tk.textPrimary }}>
                  核心能力一览
                </div>
                {FEATURES.map((f) => (
                  <div
                    key={f.title}
                    style={{
                      display: 'flex',
                      gap: 10,
                      padding: '9px 12px',
                      borderRadius: 8,
                      background: tk.cardBg,
                      border: `1px solid ${tk.cardBorder}`,
                    }}
                  >
                    <span style={{ color: tk.accent, marginTop: 2, flexShrink: 0 }}>{f.icon}</span>
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: tk.textPrimary }}>
                        {f.title}
                      </div>
                      <div style={{ fontSize: 11, color: tk.textSecondary, marginTop: 2 }}>
                        {f.desc}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {step === 2 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: tk.textPrimary }}>
                  选择您最常使用的场景
                </div>
                {USE_CASES.map((u) => {
                  const active = useCase === u.id
                  return (
                    <button
                      key={u.id}
                      onClick={() => setUseCase(u.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        padding: '11px 13px',
                        borderRadius: 8,
                        textAlign: 'left',
                        background: active ? tk.accentSoft : tk.cardBg,
                        border: active ? `1.5px solid ${tk.accent}` : `1px solid ${tk.cardBorder}`,
                      }}
                    >
                      <span style={{ color: tk.accent, flexShrink: 0 }}>{u.icon}</span>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: tk.textPrimary }}>
                          {u.title}
                        </div>
                        <div style={{ fontSize: 11, color: tk.textSecondary, marginTop: 2 }}>
                          {u.desc}
                        </div>
                      </div>
                      {active && <Check size={14} style={{ color: tk.accent, flexShrink: 0 }} />}
                    </button>
                  )
                })}
              </div>
            )}

            {step === 3 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: tk.textPrimary }}>
                  实时系统环境检测
                </div>
                {envChecks.map((item) => (
                  <div
                    key={item.label}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 8,
                      background: tk.cardBg,
                      border: `1px solid ${tk.cardBorder}`,
                    }}
                  >
                    {item.ok ? (
                      <CheckCircle size={15} style={{ color: '#22c55e', flexShrink: 0 }} />
                    ) : (
                      <AlertTriangle size={15} style={{ color: '#f59e0b', flexShrink: 0 }} />
                    )}
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: tk.textPrimary }}>
                        {item.label}
                      </div>
                      <div style={{ fontSize: 11, color: tk.textSecondary, marginTop: 1 }}>
                        {item.detail}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {step === 4 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <h2 style={{ fontSize: 20, fontWeight: 800, color: tk.textPrimary, margin: 0 }}>
                  一切就绪，开始使用！
                </h2>
                <p style={{ fontSize: 12, color: tk.textSecondary, lineHeight: 1.7, margin: 0 }}>
                  您已选择「
                  <strong style={{ color: tk.textPrimary }}>
                    {USE_CASES.find((u) => u.id === useCase)?.title ?? '数据恢复'}
                  </strong>
                  」场景，所有 6 大分类与 30+ 专业工具均已准备就绪。
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {[
                    '通过左侧 6 大分类导航，或按 ⌘K / Ctrl+K 秒级搜索任意工具',
                    '可将 .img / .raw / .dd / .vhd 磁盘镜像直接拖入窗口立即扫描',
                    '物理盘卡片支持一键查看 S.M.A.R.T. 健康报告，先评估再扫描',
                  ].map((tip) => (
                    <div
                      key={tip}
                      style={{
                        padding: '8px 12px',
                        borderRadius: 7,
                        background: tk.cardBg,
                        border: `1px solid ${tk.cardBorder}`,
                        fontSize: 11,
                        color: tk.textSecondary,
                      }}
                    >
                      • {tip}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Footer controls */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 26px 18px',
              boxShadow: `inset 0 1px 0 0 ${tk.divider}`,
              flexShrink: 0,
            }}
          >
            {step === 0 ? (
              <button
                onClick={onDismiss}
                style={{ fontSize: 11, color: tk.textSecondary, padding: '4px 0' }}
              >
                跳过引导
              </button>
            ) : (
              <button
                onClick={prev}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: 12,
                  color: tk.textSecondary,
                  padding: '6px 10px',
                }}
              >
                <ArrowLeft size={13} /> 上一步
              </button>
            )}

            <span style={{ fontSize: 10, color: tk.textSecondary }}>
              {step + 1} / {TOTAL}
            </span>

            <button
              onClick={next}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 20px',
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 700,
                background: tk.buttonPrimaryBg,
                color: tk.buttonPrimaryText,
                boxShadow: tk.accentGlow,
              }}
            >
              <span>{isLast ? '开始使用' : '下一步'}</span>
              <ArrowRight size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function StepVisual({ step, accent }: { step: number; accent: string }) {
  if (step === 0) {
    return (
      <div style={{ position: 'relative', width: 92, height: 92 }}>
        {[64, 46, 30].map((r, i) => (
          <div
            key={r}
            style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              width: r * 2,
              height: r * 2,
              borderRadius: '50%',
              border: `1.5px solid rgba(255, 255, 255, ${0.24 - i * 0.05})`,
              animation: `drm-orbit-spin ${[12, 9, 6][i]}s linear infinite ${i % 2 ? 'reverse' : ''}`,
            }}
          />
        ))}
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: 50,
            height: 50,
            borderRadius: 14,
            background: 'rgba(255, 255, 255, 0.12)',
            border: '1.5px solid rgba(255, 255, 255, 0.28)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Database size={24} style={{ color: '#ffffff' }} />
        </div>
      </div>
    )
  }

  if (step === 1) {
    return (
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {[
          <HardDrive size={18} />,
          <ShieldCheck size={18} />,
          <Archive size={18} />,
          <Activity size={18} />,
        ].map((icon, i) => (
          <div
            key={i}
            style={{
              width: 44,
              height: 44,
              borderRadius: 10,
              background: 'rgba(255, 255, 255, 0.14)',
              border: '1px solid rgba(255, 255, 255, 0.22)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              animation: `drm-fade-up 350ms ease ${i * 70}ms both`,
            }}
          >
            {icon}
          </div>
        ))}
      </div>
    )
  }

  if (step === 2) {
    return (
      <div
        style={{
          width: 78,
          height: 78,
          borderRadius: '50%',
          background: 'rgba(255, 255, 255, 0.14)',
          border: '2px solid rgba(255, 255, 255, 0.3)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Users size={32} style={{ color: '#ffffff' }} />
      </div>
    )
  }

  if (step === 3) {
    return (
      <div
        style={{
          width: 78,
          height: 78,
          borderRadius: 18,
          background: 'rgba(255, 255, 255, 0.14)',
          border: '1.5px solid rgba(255, 255, 255, 0.3)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ShieldCheck size={34} style={{ color: accent === '#00d4ff' ? accent : '#ffffff' }} />
      </div>
    )
  }

  return (
    <div
      style={{
        width: 72,
        height: 72,
        borderRadius: '50%',
        background: 'rgba(255, 255, 255, 0.16)',
        border: '2px solid rgba(255, 255, 255, 0.35)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        animation: 'drm-pulse 1.8s ease-in-out infinite',
      }}
    >
      <CheckCircle size={32} style={{ color: '#ffffff' }} />
    </div>
  )
}
