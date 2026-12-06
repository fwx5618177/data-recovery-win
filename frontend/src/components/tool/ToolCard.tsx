import React from 'react'
import {
  Zap,
  ScanSearch,
  HardDriveDownload,
  RotateCcw,
  FileSearch,
  Copy,
  Activity,
  AlertTriangle,
  Network,
  Globe,
  Share2,
  Cloud,
  Terminal,
  Disc,
  Box,
  Layers,
  Wrench,
  GitCompare,
  Usb,
  CreditCard,
  HardDrive,
  Camera,
  Smartphone,
  Disc3,
  Rewind,
  Shield,
  Clock,
  Eye,
  Lock,
  PieChart,
  Gauge,
  Trash2,
  Code2,
  Table,
  Archive,
  Database,
} from 'lucide-react'
import type { Locale, ToolDef } from '../../catalog'
import { getThemeTokens, type ResolvedTheme } from '../../theme'

const ICON_MAP: Record<string, React.ReactNode> = {
  Zap: <Zap size={14} />,
  ScanSearch: <ScanSearch size={14} />,
  HardDriveDownload: <HardDriveDownload size={14} />,
  RotateCcw: <RotateCcw size={14} />,
  FileSearch: <FileSearch size={14} />,
  Copy: <Copy size={14} />,
  Activity: <Activity size={14} />,
  AlertTriangle: <AlertTriangle size={14} />,
  Network: <Network size={14} />,
  Globe: <Globe size={14} />,
  Share2: <Share2 size={14} />,
  Cloud: <Cloud size={14} />,
  Terminal: <Terminal size={14} />,
  Disc: <Disc size={14} />,
  Box: <Box size={14} />,
  Layers: <Layers size={14} />,
  Wrench: <Wrench size={14} />,
  GitCompare: <GitCompare size={14} />,
  Usb: <Usb size={14} />,
  CreditCard: <CreditCard size={14} />,
  HardDrive: <HardDrive size={14} />,
  Camera: <Camera size={14} />,
  Smartphone: <Smartphone size={14} />,
  Disc3: <Disc3 size={14} />,
  Rewind: <Rewind size={14} />,
  Shield: <Shield size={14} />,
  Clock: <Clock size={14} />,
  Eye: <Eye size={14} />,
  Lock: <Lock size={14} />,
  PieChart: <PieChart size={14} />,
  Gauge: <Gauge size={14} />,
  Trash2: <Trash2 size={14} />,
  Code2: <Code2 size={14} />,
  Table: <Table size={14} />,
  Archive: <Archive size={14} />,
  Database: <Database size={14} />,
}

export interface ToolCardProps {
  tool: ToolDef
  resolvedTheme: ResolvedTheme
  locale: Locale
  onClick: () => void
}

export function ToolCard({ tool, resolvedTheme, locale, onClick }: ToolCardProps) {
  const tk = getThemeTokens(resolvedTheme)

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
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        cursor: 'pointer',
        background: tk.cardBg,
        border: `1px solid ${tk.cardBorder}`,
        borderRadius: 8,
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '10px 10px 6px',
        }}
      >
        <div
          style={{
            width: 26,
            height: 26,
            borderRadius: 6,
            background: tk.isDark ? 'rgba(0, 212, 255, 0.11)' : '#eef2ff',
            color: tk.accent,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {ICON_MAP[tool.iconName] || <Wrench size={14} />}
        </div>
        <span
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: tk.textPrimary,
            lineHeight: 1.3,
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {tool.name[locale]}
        </span>
        {tool.badge && (
          <span
            style={{
              fontSize: 9,
              fontWeight: 600,
              padding: '1px 5px',
              borderRadius: 4,
              background: tk.accentSoft,
              color: tk.accent,
              flexShrink: 0,
            }}
          >
            {tool.badge[locale]}
          </span>
        )}
      </div>

      <p
        style={{
          fontSize: 11,
          color: tk.textSecondary,
          lineHeight: 1.5,
          margin: 0,
          padding: '0 10px 10px',
          flex: 1,
          display: '-webkit-box',
          WebkitLineClamp: 3,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}
      >
        {tool.description[locale]}
      </p>

      <div
        style={{
          boxShadow: `inset 0 1px 0 0 ${tk.divider}`,
          padding: '8px 10px',
        }}
      >
        <button
          style={{
            width: '100%',
            height: 24,
            borderRadius: 5,
            fontSize: 11,
            fontWeight: 600,
            background: tk.isDark ? 'rgba(0, 212, 255, 0.12)' : tk.accent,
            color: tk.isDark ? '#00d4ff' : '#ffffff',
            border: tk.isDark ? '1px solid rgba(0, 212, 255, 0.25)' : 'none',
            transition: 'all 150ms ease',
          }}
          onClick={(e) => {
            e.stopPropagation()
            onClick()
          }}
        >
          {locale === 'en' ? 'Launch' : '启动'}
        </button>
      </div>
    </div>
  )
}
