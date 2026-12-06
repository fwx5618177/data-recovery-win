import React from 'react'
import { ShieldCheck, HardDrive, Disc, ArrowLeft } from 'lucide-react'
import {
  getCategoryById,
  getToolsByCategory,
  type CategoryId,
  type Locale,
  type ToolDef,
} from '../catalog'
import { extractDriveShortCode, formatDriveCapacity, type BackendDrive } from '../drive-adapters'
import { ToolCard } from '../components/tool/ToolCard'
import { getThemeTokens, type ResolvedTheme } from '../theme'

export interface CategoryPageProps {
  categoryId: CategoryId | null
  resolvedTheme: ResolvedTheme
  locale: Locale
  selectedDrive: BackendDrive | null
  drivesCount: number
  onBackHome: () => void
  onSelectTool: (tool: ToolDef) => void
  onOpenImageFile: () => void
}

export function CategoryPage({
  categoryId,
  resolvedTheme,
  locale,
  selectedDrive,
  drivesCount,
  onBackHome,
  onSelectTool,
  onOpenImageFile,
}: CategoryPageProps) {
  const tk = getThemeTokens(resolvedTheme)
  const isEn = locale === 'en'
  const category = getCategoryById(categoryId)
  const tools = getToolsByCategory(categoryId)

  if (!category) return null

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
            {category.name[locale]} {isEn ? 'Tools' : '工具'}
          </h1>
          <p style={{ fontSize: 11, color: tk.textSecondary, margin: '2px 0 0' }}>
            {isEn
              ? `${tools.length} tools available · ${category.description.en}`
              : `共 ${tools.length} 个工具 · ${category.description.zh}`}
          </p>
        </div>

        <button
          onClick={onBackHome}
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
            flexShrink: 0,
          }}
        >
          <ArrowLeft size={12} />
          <span>{isEn ? 'Home' : '返回主页'}</span>
        </button>
      </div>

      {/* Body + Contextual Side Panel */}
      <div style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 18px' }}>
          <div className="drm-tool-grid">
            {tools.map((tool) => (
              <ToolCard
                key={tool.id}
                tool={tool}
                resolvedTheme={resolvedTheme}
                locale={locale}
                onClick={() => onSelectTool(tool)}
              />
            ))}
          </div>
        </div>

        {/* Right context rail (clean replacement for mock RectangleAd) */}
        <aside
          style={{
            width: 248,
            flexShrink: 0,
            boxShadow: `inset 1px 0 0 0 ${tk.divider}`,
            padding: '14px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            overflowY: 'auto',
            background: tk.toolbarBg,
          }}
        >
          {/* Current Drive Context */}
          <div
            style={{
              background: tk.cardBg,
              border: `1px solid ${tk.cardBorder}`,
              borderRadius: 8,
              padding: 12,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 11,
                fontWeight: 600,
                color: tk.textPrimary,
                marginBottom: 8,
              }}
            >
              <HardDrive size={13} style={{ color: tk.accent }} />
              <span>{isEn ? 'Current Source Disk' : '当前目标源盘'}</span>
            </div>
            {selectedDrive ? (
              <div style={{ fontSize: 11, color: tk.textSecondary, lineHeight: 1.6 }}>
                <div style={{ fontWeight: 600, color: tk.accent }}>
                  {extractDriveShortCode(selectedDrive)}
                </div>
                <div
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 10,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={selectedDrive.path}
                >
                  {selectedDrive.path}
                </div>
                <div>{formatDriveCapacity(selectedDrive)}</div>
              </div>
            ) : (
              <div style={{ fontSize: 11, color: tk.textSecondary, lineHeight: 1.6 }}>
                {isEn
                  ? `${drivesCount} disk(s) detected. Launch any disk tool to pick a source.`
                  : `已探测到 ${drivesCount} 个本机磁盘/分区。点击左侧任意磁盘工具即可进入选盘界面。`}
              </div>
            )}
          </div>

          {/* Safe Read-only Note */}
          <div
            style={{
              background: tk.cardBg,
              border: `1px solid ${tk.cardBorder}`,
              borderRadius: 8,
              padding: 12,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 11,
                fontWeight: 600,
                color: tk.textPrimary,
                marginBottom: 6,
              }}
            >
              <ShieldCheck size={13} style={{ color: '#22c55e' }} />
              <span>{isEn ? 'Read-Only Safety' : '只读安全原则'}</span>
            </div>
            <p style={{ fontSize: 10, color: tk.textSecondary, lineHeight: 1.65, margin: 0 }}>
              {isEn
                ? 'All scan and forensic operations open the source strictly read-only. For failing drives, clone to a .img file first.'
                : '所有扫描与取证操作均以只读方式打开源盘。若硬盘存在异响或坏道，建议优先制作 .img 镜像文件后再扫描。'}
            </p>
            <button
              onClick={onOpenImageFile}
              style={{
                marginTop: 10,
                width: '100%',
                height: 26,
                borderRadius: 6,
                fontSize: 10,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                background: tk.buttonGhostBg,
                color: tk.accent,
                border: `1px solid ${tk.accentBorder}`,
              }}
            >
              <Disc size={11} />
              <span>{isEn ? 'Open .img Image' : '直接加载磁盘镜像'}</span>
            </button>
          </div>
        </aside>
      </div>
    </div>
  )
}
