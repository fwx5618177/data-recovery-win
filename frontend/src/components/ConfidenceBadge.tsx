import React from 'react'
import { confidenceTier } from '../recovery-helpers'
import { IconCheck, IconAlertTriangle } from '../icons'

interface ConfidenceBadgeProps {
  file: any
  size?: 'sm' | 'md'
}

/**
 * ConfidenceBadge —— 4 档可视徽章，替代 FileTable 之前那条"87%"百分比条。
 */
export default function ConfidenceBadge({ file, size = 'sm' }: ConfidenceBadgeProps) {
  const tier = confidenceTier(file)
  const padding = size === 'md' ? '3px 10px' : '1px 8px'
  const fontSize = size === 'md' ? 12 : 11
  return (
    <span
      className={`confidence-badge confidence-badge--${tier.key}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding,
        fontSize,
        fontWeight: 600,
        borderRadius: 999,
        color: '#fff',
        background: tier.color,
        whiteSpace: 'nowrap',
        lineHeight: 1.4,
      }}
      title={`置信度 ${Math.round(Number(file?.confidence || 0) * 100)}% — ${tier.label}`}
    >
      {tier.key === 'high' ? <IconCheck size={size === 'md' ? 13 : 11} /> : null}
      {tier.key === 'low' ? <IconAlertTriangle size={size === 'md' ? 13 : 11} /> : null}
      {tier.label}
    </span>
  )
}
