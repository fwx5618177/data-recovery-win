import React, { useEffect, useState } from 'react'
import { Field, GenericModal, ModalProps, TextInput, getErrorMessage } from './ModalPrimitives'

export function DiskDumpModal({ wailsApp, selectedDrive, onClose, onStarted }: ModalProps) {
  const [outImg, setOutImg] = useState('')
  const [phase, setPhase] = useState('input') // input → starting
  const [err, setErr] = useState('')

  const drivePath = selectedDrive?.path || ''
  const driveSize = selectedDrive?.size || 0

  useEffect(() => {
    const label = selectedDrive?.label || selectedDrive?.name
    if (label && !outImg) {
      const safeName = label.replace(/[^a-zA-Z0-9_-]/g, '_') || 'disk'
      setOutImg(`~/Desktop/${safeName}.img`)
    }
  }, [selectedDrive, outImg])

  async function start() {
    setErr('')
    setPhase('starting')
    try {
      await wailsApp?.DumpDisk?.(drivePath, outImg)
      onStarted?.()
      onClose()
    } catch (e) {
      setErr(String(getErrorMessage(e)))
      setPhase('input')
    }
  }

  return (
    <GenericModal
      title="💾 整盘镜像 dump (.img)"
      onClose={onClose}
      width={560}
      footer={
        <>
          <button className="btn btn--sm" onClick={onClose}>
            取消
          </button>
          <button
            className="btn btn--sm btn--primary"
            onClick={start}
            disabled={!drivePath || !outImg || phase === 'starting'}
          >
            {phase === 'starting' ? '启动中…' : '开始 dump'}
          </button>
        </>
      }
    >
      {!drivePath ? (
        <div className="banner banner--info" style={{ margin: 0 }}>
          <div className="banner__content">
            <div className="banner__title">未选源盘</div>
            <div className="banner__text">先回磁盘选择页选要 dump 的源盘，再打开本对话框</div>
          </div>
        </div>
      ) : (
        <>
          <Field label="源盘">
            <div
              className="mono"
              style={{
                padding: '6px 10px',
                border: '1px solid var(--border)',
                borderRadius: 6,
                background: 'var(--bg-inset)',
                fontSize: 12,
              }}
            >
              {drivePath}
              {driveSize > 0 && (
                <span className="muted" style={{ marginLeft: 8 }}>
                  ({(driveSize / 1024 / 1024 / 1024).toFixed(1)} GB)
                </span>
              )}
            </div>
          </Field>
          <Field label="输出 .img 路径" hint="⚠️ 必须在不同物理盘上（避免覆盖源盘扇区）">
            <div style={{ display: 'flex', gap: 8 }}>
              <TextInput
                value={outImg}
                onChange={setOutImg}
                placeholder="点右侧按钮打开系统文件保存对话框"
              />
              <button
                className="btn btn--sm"
                onClick={async () => {
                  try {
                    const picked = await wailsApp?.SelectImageSavePath?.()
                    if (picked) setOutImg(picked)
                  } catch (e: unknown) {
                    setErr('选保存路径失败：' + getErrorMessage(e))
                  }
                }}
                title="选择保存位置"
              >
                选位置…
              </button>
            </div>
          </Field>
          {driveSize > 0 && (
            <div className="muted" style={{ fontSize: 11 }}>
              预计耗时：{Math.ceil(driveSize / (200 * 1024 * 1024) / 60)} -{' '}
              {Math.ceil(driveSize / (50 * 1024 * 1024) / 60)} 分钟 （SATA SSD ~200 MB/s / SATA HDD
              ~50 MB/s 估算）
            </div>
          )}
        </>
      )}
      {err && (
        <div className="banner banner--danger" style={{ margin: '12px 0 0 0' }}>
          <div className="banner__content">
            <div className="banner__title">失败</div>
            <div className="banner__text">{err}</div>
          </div>
        </div>
      )}
    </GenericModal>
  )
}
