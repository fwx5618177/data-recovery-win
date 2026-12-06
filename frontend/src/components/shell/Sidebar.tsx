import React from 'react'
import {
  HardDrive,
  Server,
  Archive,
  Plug,
  Fingerprint,
  Wrench,
  Monitor,
  Globe,
  Bell,
  FileDown,
  Info,
  Database,
  ChevronRight,
  Activity,
} from 'lucide-react'
import { CATEGORIES, type CategoryId, type Locale } from '../../catalog'
import { getThemeTokens, type ResolvedTheme } from '../../theme'

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  HardDrive: <HardDrive size={15} />,
  Server: <Server size={15} />,
  Archive: <Archive size={15} />,
  Plug: <Plug size={15} />,
  Fingerprint: <Fingerprint size={15} />,
  Wrench: <Wrench size={15} />,
}

export type AppPage = 'home' | 'category' | 'tool' | 'workbench' | 'recovery'

export interface SidebarProps {
  resolvedTheme: ResolvedTheme
  locale: Locale
  onLocaleChange: (next: Locale) => void
  appVersion: string
  page: AppPage
  selectedCategoryId: CategoryId | null
  onSelectHome: () => void
  onSelectCategory: (id: CategoryId) => void
  onSelectWorkbench?: () => void
  hasActiveWorkbench: boolean
  scanActive: boolean
  recoveryActive: boolean
  isAdmin: boolean
  bridgeState: string
  activeTaskCount: number
  onToggleTasks: () => void
  onExportDiagnostics: () => void
  onOpenAbout: () => void
  onShowStatus: () => void
}

const COPY = {
  zh: {
    appName: '数据恢复大师',
    edition: '离线专业版',
    categories: '功能分类',
    workspace: '当前任务',
    workbench: '扫描工作台',
    recovery: '恢复报告',
    tools: '系统工具',
    language: '语言',
    status: '系统状态',
    statusReady: '运行中',
    statusNoAdmin: '未提权',
    statusOffline: '离线',
    tasks: '任务队列',
    export: '导出诊断包',
    about: '关于软件',
  },
  en: {
    appName: 'Data Recovery Master',
    edition: 'Offline Pro',
    categories: 'Categories',
    workspace: 'Active Task',
    workbench: 'Scan Workbench',
    recovery: 'Recovery Report',
    tools: 'Utilities',
    language: 'Language',
    status: 'Engine Status',
    statusReady: 'Running',
    statusNoAdmin: 'Limited',
    statusOffline: 'Offline',
    tasks: 'Task Queue',
    export: 'Export Diagnostics',
    about: 'About',
  },
}

export function Sidebar({
  resolvedTheme,
  locale,
  onLocaleChange,
  appVersion,
  page,
  selectedCategoryId,
  onSelectHome,
  onSelectCategory,
  onSelectWorkbench,
  hasActiveWorkbench,
  scanActive,
  recoveryActive,
  isAdmin,
  bridgeState,
  activeTaskCount,
  onToggleTasks,
  onExportDiagnostics,
  onOpenAbout,
  onShowStatus,
}: SidebarProps) {
  const tk = getThemeTokens(resolvedTheme)
  const tx = COPY[locale]
  const isEn = locale === 'en'

  const labelColor = tk.isDark ? 'rgba(148, 163, 184, 0.48)' : 'rgba(0, 0, 0, 0.38)'
  const utilColor = tk.isDark ? 'rgba(148, 163, 184, 0.72)' : 'rgba(0, 0, 0, 0.56)'

  const statusMeta =
    bridgeState !== 'ready'
      ? {
          text: tx.statusOffline,
          bg: tk.isDark ? 'rgba(248, 113, 113, 0.16)' : '#fee2e2',
          fg: tk.isDark ? '#f87171' : '#b91c1c',
        }
      : !isAdmin
        ? {
            text: tx.statusNoAdmin,
            bg: tk.isDark ? 'rgba(251, 191, 36, 0.16)' : '#fef3c7',
            fg: tk.isDark ? '#fbbf24' : '#b45309',
          }
        : {
            text: tx.statusReady,
            bg: tk.isDark ? 'rgba(74, 222, 128, 0.16)' : '#dcfce7',
            fg: tk.isDark ? '#4ade80' : '#15803d',
          }

  const getNavStyle = (isActive: boolean): React.CSSProperties => {
    if (tk.isDark) {
      return {
        background: isActive ? 'rgba(0, 212, 255, 0.12)' : 'transparent',
        color: isActive ? '#00d4ff' : 'rgba(148, 163, 184, 0.78)',
        border: isActive ? '1px solid rgba(0, 212, 255, 0.24)' : '1px solid transparent',
      }
    }
    return {
      background: isActive ? '#ffffff' : 'transparent',
      color: isActive ? tk.accent : 'rgba(0, 0, 0, 0.62)',
      border: isActive ? `1px solid ${tk.accentBorder}` : '1px solid transparent',
      boxShadow: isActive ? '0 1px 4px rgba(0, 0, 0, 0.07)' : 'none',
    }
  }

  return (
    <aside
      style={{
        width: 204,
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        background: tk.sidebarBg,
        boxShadow: `inset -1px 0 0 0 ${tk.divider}`,
        overflow: 'hidden',
      }}
    >
      {/* Brand header */}
      <button
        onClick={onSelectHome}
        style={{
          padding: '14px 16px 12px',
          boxShadow: `inset 0 -1px 0 0 ${tk.divider}`,
          flexShrink: 0,
          textAlign: 'left',
          width: '100%',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              flexShrink: 0,
              background: tk.isDark
                ? 'rgba(0, 212, 255, 0.15)'
                : tk.isLight
                  ? '#dbeafe'
                  : '#e0e9ff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Database size={17} style={{ color: tk.accent }} />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                fontSize: isEn ? 11 : 12,
                fontWeight: 700,
                color: tk.accent,
                lineHeight: 1.3,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {tx.appName}
            </div>
            <div
              style={{
                fontSize: 9,
                color: tk.isDark ? 'rgba(0, 212, 255, 0.48)' : 'rgba(0, 0, 0, 0.42)',
                marginTop: 1,
                fontFamily: 'var(--font-mono)',
              }}
            >
              {appVersion || 'dev'} · {tx.edition}
            </div>
          </div>
        </div>
      </button>

      {/* Active workbench shortcut (only shown when scan/recovery session exists) */}
      {hasActiveWorkbench && onSelectWorkbench && (
        <div style={{ padding: '8px 8px 2px', flexShrink: 0 }}>
          <div
            style={{
              fontSize: 9,
              color: labelColor,
              padding: '2px 8px 5px',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              fontWeight: 600,
            }}
          >
            {tx.workspace}
          </div>
          <button
            onClick={onSelectWorkbench}
            style={{
              width: '100%',
              height: 32,
              padding: '0 8px',
              borderRadius: 6,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 11,
              fontWeight: page === 'workbench' || page === 'recovery' ? 600 : 500,
              textAlign: 'left',
              ...getNavStyle(page === 'workbench' || page === 'recovery'),
            }}
          >
            <Activity size={14} style={{ flexShrink: 0, color: tk.accent }} />
            <span
              style={{
                flex: 1,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {page === 'recovery' ? tx.recovery : tx.workbench}
            </span>
            {(scanActive || recoveryActive) && (
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: '#4ade80',
                  flexShrink: 0,
                }}
              />
            )}
          </button>
        </div>
      )}

      {/* Categories navigation */}
      <nav style={{ padding: '8px 8px 4px', flexShrink: 0 }}>
        <div
          style={{
            fontSize: 9,
            color: labelColor,
            padding: '2px 8px 6px',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            fontWeight: 600,
          }}
        >
          {tx.categories}
        </div>
        {CATEGORIES.map((cat) => {
          const isActive = selectedCategoryId === cat.id && (page === 'category' || page === 'tool')
          return (
            <button
              key={cat.id}
              onClick={() => onSelectCategory(cat.id)}
              style={{
                width: '100%',
                height: 32,
                padding: '0 8px',
                borderRadius: 6,
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                fontSize: 11,
                fontWeight: isActive ? 600 : 400,
                textAlign: 'left',
                marginBottom: 2,
                transition: 'all 150ms ease',
                ...getNavStyle(isActive),
              }}
            >
              <span style={{ flexShrink: 0, opacity: isActive ? 1 : 0.72, display: 'flex' }}>
                {CATEGORY_ICONS[cat.iconName] || <HardDrive size={15} />}
              </span>
              <span
                style={{
                  flex: 1,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {cat.name[locale]}
              </span>
              {isActive && <ChevronRight size={11} style={{ flexShrink: 0, opacity: 0.55 }} />}
            </button>
          )
        })}
      </nav>

      {/* Divider */}
      <div style={{ margin: '6px 12px', height: 1, background: tk.divider, flexShrink: 0 }} />

      {/* Utilities */}
      <div style={{ padding: '2px 8px', flexShrink: 0 }}>
        <div
          style={{
            fontSize: 9,
            color: labelColor,
            padding: '2px 8px 6px',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            fontWeight: 600,
          }}
        >
          {tx.tools}
        </div>

        {/* Language row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '0 8px',
            height: 28,
            marginBottom: 2,
          }}
        >
          <Globe size={14} style={{ color: utilColor, flexShrink: 0 }} />
          <span style={{ fontSize: 11, color: utilColor, flex: 1 }}>{tx.language}</span>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: tk.pillBg,
              borderRadius: 6,
              padding: 2,
              gap: 1,
              flexShrink: 0,
            }}
          >
            {(['zh', 'en'] as const).map((l) => (
              <button
                key={l}
                onClick={() => onLocaleChange(l)}
                style={{
                  fontSize: 9,
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: 4,
                  background: locale === l ? tk.accentSoft : 'transparent',
                  color: locale === l ? tk.accent : labelColor,
                  transition: 'all 150ms ease',
                  letterSpacing: '0.03em',
                }}
              >
                {l === 'zh' ? '中文' : 'EN'}
              </button>
            ))}
          </div>
        </div>

        {/* Status button */}
        <SidebarUtilButton
          icon={<Monitor size={14} />}
          label={tx.status}
          color={utilColor}
          badge={statusMeta.text}
          badgeBg={statusMeta.bg}
          badgeFg={statusMeta.fg}
          onClick={onShowStatus}
        />

        {/* Task Queue button */}
        <SidebarUtilButton
          icon={<Bell size={14} />}
          label={tx.tasks}
          color={utilColor}
          badge={activeTaskCount > 0 ? String(activeTaskCount) : undefined}
          badgeBg={tk.accentSoft}
          badgeFg={tk.accent}
          onClick={onToggleTasks}
        />

        {/* Export Diagnostics */}
        <SidebarUtilButton
          icon={<FileDown size={14} />}
          label={tx.export}
          color={utilColor}
          onClick={onExportDiagnostics}
        />

        {/* About */}
        <SidebarUtilButton
          icon={<Info size={14} />}
          label={tx.about}
          color={utilColor}
          onClick={onOpenAbout}
        />
      </div>

      <div style={{ flex: 1 }} />
    </aside>
  )
}

function SidebarUtilButton({
  icon,
  label,
  color,
  badge,
  badgeBg,
  badgeFg,
  onClick,
}: {
  icon: React.ReactNode
  label: string
  color: string
  badge?: string
  badgeBg?: string
  badgeFg?: string
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      style={{
        width: '100%',
        height: 28,
        padding: '0 8px',
        borderRadius: 6,
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        fontSize: 11,
        textAlign: 'left',
        color,
        background: 'transparent',
        marginBottom: 2,
        transition: 'background 150ms ease',
      }}
    >
      <span style={{ flexShrink: 0, display: 'flex' }}>{icon}</span>
      <span
        style={{
          flex: 1,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </span>
      {badge && (
        <span
          style={{
            fontSize: 9,
            fontWeight: 600,
            padding: '1px 6px',
            borderRadius: 4,
            flexShrink: 0,
            background: badgeBg,
            color: badgeFg,
          }}
        >
          {badge}
        </span>
      )}
    </button>
  )
}
