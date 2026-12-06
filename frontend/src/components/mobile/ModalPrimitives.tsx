import React, { useEffect, useRef } from 'react'
import { IconX } from '../../icons'

export function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

// 所有 modal 的通用 prop shape —— wailsApp / outputDir / selectedDrive / 回调
// 故意宽松：让 modal 组件内部按需用，避免一次给 8 个 modal 都加严格 props 定义。
// 渐进迁移：未来逐个 modal 改严格 props 类型。
export type ModalProps = {
  wailsApp?: any
  outputDir?: string
  selectedDrive?: any
  onClose: () => void
  onStarted?: () => void
  onStartedScan?: (hit: any) => void
  [k: string]: any
}

// 通用 modal 壳：复用 preview-modal CSS，但内容可定制
// width 是 inner 的 max-width（默认 600）
//
// v2.8.53 修复"弹窗自动关闭"用户报告:
//   - **去掉**背景遮罩点击关闭。用户报"ADB 拉手机目录弹窗会自动关闭"，根因是
//     在 modal 边缘 / autocomplete 弹出层 / browser native picker 等地方点击
//     往往落在遮罩 (preview-modal) 上 → 触发 onClose。业界主流（Material UI / Radix）
//     默认也不是背景点关闭。改成只能通过 X 按钮 / Cancel / ESC 关闭。
//   - ESC 仍能关，但 modal 期间长任务（如 pull 中）应禁用 —— 由调用方控制。
export function GenericModal({
  title,
  onClose,
  width = 600,
  children,
  footer,
}: {
  title: string
  onClose: () => void
  width?: number
  children: React.ReactNode
  footer?: React.ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    globalThis.addEventListener('keydown', onKey)
    // 自动 focus 到第一个 input
    setTimeout(() => {
      const input = ref.current?.querySelector<HTMLElement>('input, button, textarea, select')
      input?.focus()
    }, 50)
    return () => globalThis.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="preview-modal" role="dialog" aria-label={title}>
      <div className="preview-modal__inner" ref={ref} style={{ maxWidth: `min(${width}px, 92vw)` }}>
        <div className="preview-modal__header">
          <div className="preview-modal__title">{title}</div>
          <button
            className="btn btn--sm btn--ghost"
            onClick={onClose}
            title="关闭 (Esc)"
            aria-label="关闭对话框"
            style={{
              minWidth: 32,
              minHeight: 32,
              padding: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <IconX size={14} />
          </button>
        </div>
        <div
          className="preview-modal__body"
          style={{ display: 'block', padding: 16, background: 'var(--bg-surface)' }}
        >
          {children}
        </div>
        {footer && (
          <div
            className="preview-modal__footer"
            style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

// 表单字段 helper —— 标签 + input 一体化
interface FieldProps {
  label: string
  hint?: React.ReactNode
  children: React.ReactNode
}
export function Field({ label, hint, children }: FieldProps) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
        {label}
      </label>
      {children}
      {hint && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>{hint}</div>}
    </div>
  )
}

interface TextInputProps {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  type?: string
  disabled?: boolean
}
export function TextInput({
  value,
  onChange,
  placeholder,
  type = 'text',
  disabled,
}: TextInputProps) {
  return (
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      disabled={disabled}
      style={{
        width: '100%',
        padding: '6px 10px',
        border: '1px solid var(--border)',
        borderRadius: 6,
        background: disabled ? 'var(--bg-inset)' : 'var(--bg-surface)',
        color: 'var(--text)',
        fontSize: 13,
        boxSizing: 'border-box',
      }}
    />
  )
}

// =============================================================================
// 1. CloudBackupsModal —— 云盘扫描结果可点击
// =============================================================================
//
// 旧路径：alert 一段长文本，用户要复制粘贴路径才能扫
// 新路径：list view，每条 hit 旁边一个 "🔍 扫描" 按钮直接调
//         StartIOSBackupScan / 触发 Android backup scan
