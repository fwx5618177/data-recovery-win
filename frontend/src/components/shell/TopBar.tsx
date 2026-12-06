import React from 'react'
import { Monitor, Search, Home, Layers } from 'lucide-react'
import type { Theme, ResolvedTheme } from '../../theme'
import type { Locale } from '../../catalog'

const SCHEMES: { id: Theme; label: Record<Locale, string>; dot: string }[] = [
  { id: 'dark', label: { zh: '暗黑', en: 'Dark' }, dot: '#00d4ff' },
  { id: 'light', label: { zh: '明亮', en: 'Light' }, dot: '#60a5fa' },
  { id: 'pro', label: { zh: '专业', en: 'Pro' }, dot: '#6366f1' },
  { id: 'system', label: { zh: '系统', en: 'System' }, dot: '#94a3b8' },
]

export interface TopBarProps {
  theme: Theme
  resolvedTheme: ResolvedTheme
  onThemeChange: (next: Theme) => void
  locale: Locale
  statusTitle: string
  onOpenCommandPalette: () => void
  onGoHome: () => void
  inWorkbenchOrRecovery: boolean
}

export function TopBar({
  theme,
  onThemeChange,
  locale,
  statusTitle,
  onOpenCommandPalette,
  onGoHome,
  inWorkbenchOrRecovery,
}: TopBarProps) {
  const dimText = 'rgba(255, 255, 255, 0.48)'

  return (
    <header
      style={{
        background: '#0f1117',
        height: 32,
        paddingLeft: 12,
        paddingRight: 12,
        display: 'flex',
        alignItems: 'center',
        flexShrink: 0,
        position: 'relative',
        userSelect: 'none',
        boxShadow: 'inset 0 -1px 0 0 rgba(255, 255, 255, 0.06)',
      }}
    >
      {/* Left: Quick Home + Command Palette trigger */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        <button
          onClick={onGoHome}
          title={locale === 'en' ? 'Back to Home' : '返回主页'}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            height: 22,
            padding: '0 8px',
            borderRadius: 5,
            background: 'rgba(255, 255, 255, 0.06)',
            color: 'rgba(255, 255, 255, 0.72)',
            fontSize: 10,
            fontWeight: 500,
          }}
        >
          {inWorkbenchOrRecovery ? <Layers size={11} /> : <Home size={11} />}
          <span>{locale === 'en' ? 'Home' : '主页'}</span>
        </button>

        <button
          onClick={onOpenCommandPalette}
          title={locale === 'en' ? 'Quick tool search (Ctrl/Cmd+K)' : '快速搜索工具 (Ctrl/Cmd+K)'}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            height: 22,
            padding: '0 8px',
            borderRadius: 5,
            background: 'rgba(255, 255, 255, 0.06)',
            color: 'rgba(255, 255, 255, 0.56)',
            fontSize: 10,
          }}
        >
          <Search size={10} />
          <span>{locale === 'en' ? 'Search tools…' : '快速找工具…'}</span>
          <kbd
            style={{
              fontSize: 9,
              padding: '0 4px',
              borderRadius: 3,
              background: 'rgba(255, 255, 255, 0.08)',
              color: 'rgba(255, 255, 255, 0.5)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            ⌘K
          </kbd>
        </button>
      </div>

      {/* Center: App tagline or live scan status */}
      <span
        style={{
          position: 'absolute',
          left: '50%',
          transform: 'translateX(-50%)',
          fontSize: 11,
          color: dimText,
          pointerEvents: 'none',
          whiteSpace: 'nowrap',
          maxWidth: '42%',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {statusTitle}
      </span>

      {/* Right: 4-option Theme Switcher */}
      <div
        style={{
          marginLeft: 'auto',
          display: 'flex',
          alignItems: 'center',
          background: 'rgba(255, 255, 255, 0.06)',
          borderRadius: 6,
          padding: '2px 3px',
          gap: 1,
        }}
      >
        {SCHEMES.map((s) => {
          const isActive = theme === s.id
          return (
            <button
              key={s.id}
              onClick={() => onThemeChange(s.id)}
              title={locale === 'en' ? `Switch to ${s.label.en} theme` : `切换至${s.label.zh}主题`}
              style={{
                height: 20,
                padding: '0 8px',
                borderRadius: 4,
                fontSize: 10,
                fontWeight: isActive ? 700 : 400,
                background: isActive ? 'rgba(255, 255, 255, 0.14)' : 'transparent',
                color: isActive ? '#ffffff' : 'rgba(255, 255, 255, 0.36)',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                transition: 'all 150ms ease',
              }}
            >
              {s.id === 'system' ? (
                <Monitor
                  size={9}
                  style={{
                    color: isActive ? '#ffffff' : 'rgba(255, 255, 255, 0.36)',
                    flexShrink: 0,
                  }}
                />
              ) : (
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: isActive ? s.dot : 'rgba(255, 255, 255, 0.2)',
                    flexShrink: 0,
                  }}
                />
              )}
              <span>{s.label[locale]}</span>
            </button>
          )
        })}
      </div>
    </header>
  )
}
