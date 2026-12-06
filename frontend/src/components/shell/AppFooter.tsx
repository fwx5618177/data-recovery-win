import React from 'react'
import { ChevronRight, Circle } from 'lucide-react'
import { getCategoryById, getToolById, type CategoryId, type Locale } from '../../catalog'
import { extractDriveShortCode, formatDriveCapacity, type BackendDrive } from '../../drive-adapters'
import type { ResolvedTheme } from '../../theme'
import type { AppPage } from './Sidebar'

export interface AppFooterProps {
  resolvedTheme: ResolvedTheme
  locale: Locale
  page: AppPage
  selectedCategoryId: CategoryId | null
  selectedToolId: string | null
  selectedDrive: BackendDrive | null
  scanActive: boolean
  scanPercent: number
  filesFound: number
  recoveryActive: boolean
  appVersion: string
  platform: string
}

export function AppFooter({
  resolvedTheme,
  locale,
  page,
  selectedCategoryId,
  selectedToolId,
  selectedDrive,
  scanActive,
  scanPercent,
  filesFound,
  recoveryActive,
  appVersion,
  platform,
}: AppFooterProps) {
  const isEn = locale === 'en'
  const textColor = 'rgba(255, 255, 255, 0.42)'
  const sepColor = 'rgba(255, 255, 255, 0.14)'
  const accentColor =
    resolvedTheme === 'dark'
      ? 'rgba(0, 212, 255, 0.8)'
      : resolvedTheme === 'light'
        ? 'rgba(96, 165, 250, 0.9)'
        : 'rgba(99, 159, 252, 0.85)'

  const cat = getCategoryById(selectedCategoryId)
  const tool = getToolById(selectedToolId)

  const breadcrumbs: string[] = [isEn ? 'Home' : '主页']
  if (page === 'category' && cat) {
    breadcrumbs.push(cat.name[locale])
  } else if (page === 'tool') {
    if (cat) breadcrumbs.push(cat.name[locale])
    breadcrumbs.push(tool ? tool.name[locale] : isEn ? 'Disk Selection' : '磁盘选择')
  } else if (page === 'workbench') {
    breadcrumbs.push(isEn ? 'Scan Workbench' : '扫描工作台')
  } else if (page === 'recovery') {
    breadcrumbs.push(isEn ? 'Recovery Report' : '恢复报告')
  }

  let statusMsg = isEn ? 'Ready' : '就绪'
  let dotColor = '#4ade80'
  if (recoveryActive) {
    statusMsg = isEn ? 'Recovery in progress…' : '正在恢复文件…'
    dotColor = '#60a5fa'
  } else if (scanActive) {
    statusMsg = isEn
      ? `Scanning ${Math.round(scanPercent)}% · ${filesFound.toLocaleString()} files found`
      : `扫描中 ${Math.round(scanPercent)}% · 已发现 ${filesFound.toLocaleString()} 个文件`
    dotColor = '#00d4ff'
  } else if (selectedDrive) {
    statusMsg = isEn
      ? `Selected: ${extractDriveShortCode(selectedDrive)} · ${formatDriveCapacity(selectedDrive)}`
      : `已选: ${extractDriveShortCode(selectedDrive)} · ${formatDriveCapacity(selectedDrive)}`
  } else if (page === 'tool') {
    statusMsg = isEn ? 'Please select a disk or partition' : '请选择需要操作的磁盘或分区'
  }

  return (
    <footer
      style={{
        background: '#0f1117',
        height: 22,
        padding: '0 14px',
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        flexShrink: 0,
        boxShadow: 'inset 0 1px 0 0 rgba(255, 255, 255, 0.06)',
        userSelect: 'none',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        {breadcrumbs.map((crumb, i) => (
          <span key={`${crumb}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {i > 0 && <ChevronRight size={9} style={{ color: sepColor }} />}
            <span
              style={{
                fontSize: 10,
                color: i === breadcrumbs.length - 1 ? accentColor : textColor,
              }}
            >
              {crumb}
            </span>
          </span>
        ))}
      </div>

      <span style={{ width: 1, height: 10, background: sepColor }} />

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
        <Circle size={5} style={{ color: dotColor, fill: dotColor, flexShrink: 0 }} />
        <span
          style={{
            fontSize: 10,
            color: textColor,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {statusMsg}
        </span>
      </div>

      <div style={{ flex: 1 }} />
      <span style={{ fontSize: 10, color: textColor, fontFamily: 'var(--font-mono)' }}>
        {platform ? `${platform} · ` : ''}
        {appVersion || 'dev'}
      </span>
    </footer>
  )
}
