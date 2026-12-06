import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X, ArrowRight } from 'lucide-react'
import { getCategoryById, searchTools, type Locale, type ToolDef } from '../../catalog'
import { getThemeTokens, type ResolvedTheme } from '../../theme'

export interface CommandPaletteProps {
  open: boolean
  resolvedTheme: ResolvedTheme
  locale: Locale
  onClose: () => void
  onSelectTool: (tool: ToolDef) => void
}

export function CommandPalette({
  open,
  resolvedTheme,
  locale,
  onClose,
  onSelectTool,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [activeIdx, setActiveIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const tk = getThemeTokens(resolvedTheme)

  const results = useMemo(() => searchTools(query, locale), [query, locale])

  useEffect(() => {
    if (open) {
      setQuery('')
      setActiveIdx(0)
      setTimeout(() => inputRef.current?.focus(), 20)
    }
  }, [open])

  useEffect(() => {
    setActiveIdx(0)
  }, [query])

  if (!open) return null

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx((i) => Math.min(i + 1, Math.max(0, results.length - 1)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && results[activeIdx]) {
      e.preventDefault()
      onSelectTool(results[activeIdx])
      onClose()
    }
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 950,
        background: tk.overlayBg,
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '12vh',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        style={{
          width: 560,
          maxWidth: '92%',
          maxHeight: '68vh',
          background: tk.modalBg,
          borderRadius: 12,
          border: `1px solid ${tk.cardBorder}`,
          boxShadow: tk.isDark
            ? '0 28px 72px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(0, 212, 255, 0.12)'
            : '0 24px 60px rgba(0, 0, 0, 0.18)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          animation: 'drm-modal-in 160ms ease both',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 14px',
            boxShadow: `inset 0 -1px 0 0 ${tk.divider}`,
          }}
        >
          <Search size={15} style={{ color: tk.accent, flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              locale === 'en'
                ? 'Search tools, features, NAS, BitLocker, SMART, OCR…'
                : '搜索全部恢复与取证工具（如 SMART、BitLocker、NAS、OCR、镜像）…'
            }
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              fontSize: 13,
              color: tk.textPrimary,
            }}
          />
          <button
            onClick={onClose}
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: tk.pillBg,
              color: tk.textSecondary,
            }}
          >
            <X size={13} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 8 }}>
          {results.length === 0 ? (
            <div
              style={{
                padding: '28px 16px',
                textAlign: 'center',
                fontSize: 12,
                color: tk.textSecondary,
              }}
            >
              {locale === 'en' ? 'No matching tools found' : '没有匹配的工具'}
            </div>
          ) : (
            results.map((tool, idx) => {
              const cat = getCategoryById(tool.categoryId)
              const active = idx === activeIdx
              return (
                <button
                  key={tool.id}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    onSelectTool(tool)
                    onClose()
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '9px 10px',
                    borderRadius: 8,
                    textAlign: 'left',
                    background: active ? tk.accentSoft : 'transparent',
                    border: active ? `1px solid ${tk.accentBorder}` : '1px solid transparent',
                    marginBottom: 2,
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          color: active ? tk.accent : tk.textPrimary,
                        }}
                      >
                        {tool.name[locale]}
                      </span>
                      {cat && (
                        <span
                          style={{
                            fontSize: 9,
                            padding: '1px 6px',
                            borderRadius: 4,
                            background: tk.pillBg,
                            color: tk.textSecondary,
                          }}
                        >
                          {cat.name[locale]}
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        fontSize: 10,
                        color: tk.textSecondary,
                        marginTop: 2,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {tool.description[locale]}
                    </div>
                  </div>
                  <ArrowRight
                    size={13}
                    style={{ color: active ? tk.accent : tk.textMuted, flexShrink: 0 }}
                  />
                </button>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
