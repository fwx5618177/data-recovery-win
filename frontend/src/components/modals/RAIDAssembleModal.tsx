import React, { useState } from 'react'
import { GenericModal, Field, getErrorMessage } from '../mobile/ModalPrimitives'
import type { BackendDrive } from '../../drive-adapters'
import { extractDriveShortCode, formatDriveCapacity } from '../../drive-adapters'

interface DetectedArray {
  uuid: string
  name?: string
  level: string
  chunkBytes: number
  raidDisks: number
  orderedPaths?: string[]
  members?: Array<{ path: string; role: number; devUUID?: string }>
}

export interface RAIDAssembleModalProps {
  wailsApp: any
  drives: BackendDrive[]
  onClose: () => void
  onStarted?: (label: string) => void
}

const STRIPE_PRESETS = [
  { label: '64 KB', value: 64 * 1024 },
  { label: '128 KB', value: 128 * 1024 },
  { label: '256 KB', value: 256 * 1024 },
  { label: '512 KB', value: 512 * 1024 },
  { label: '1 MB', value: 1024 * 1024 },
]

export function RAIDAssembleModal({
  wailsApp,
  drives,
  onClose,
  onStarted,
}: RAIDAssembleModalProps) {
  const realDrives = drives.filter((d) => d.driveType !== 'dev-placeholder')
  const [diskPaths, setDiskPaths] = useState<string[]>([])
  const [level, setLevel] = useState<'raid0' | 'raid1' | 'raid5'>('raid5')
  const [stripeBytes, setStripeBytes] = useState<number>(64 * 1024)
  const [mode, setMode] = useState<'full' | 'quick' | 'deep'>('full')

  const [detecting, setDetecting] = useState(false)
  const [detected, setDetected] = useState<DetectedArray[] | null>(null)
  const [starting, setStarting] = useState(false)
  const [err, setErr] = useState('')

  function toggleDrivePath(path: string) {
    setDiskPaths((prev) => (prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]))
  }

  async function addImageMember() {
    try {
      const picked = await wailsApp?.SelectImageFile?.()
      if (picked && !diskPaths.includes(picked)) {
        setDiskPaths((prev) => [...prev, picked])
      }
    } catch (e) {
      setErr('选择镜像失败：' + getErrorMessage(e))
    }
  }

  function addMissingSlot() {
    setDiskPaths((prev) => [...prev, ''])
  }

  function moveSlot(idx: number, delta: -1 | 1) {
    setDiskPaths((prev) => {
      const target = idx + delta
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      const tmp = next[idx]
      next[idx] = next[target]
      next[target] = tmp
      return next
    })
  }

  function removeSlot(idx: number) {
    setDiskPaths((prev) => prev.filter((_, i) => i !== idx))
  }

  async function runAutoDetect() {
    setErr('')
    setDetecting(true)
    try {
      const candidates =
        diskPaths.filter(Boolean).length > 0
          ? diskPaths.filter(Boolean)
          : realDrives.map((d) => d.path)
      if (candidates.length === 0) {
        setErr('当前没有可探测的磁盘或镜像，请先添加成员盘或镜像文件。')
        setDetecting(false)
        return
      }
      const arrays: DetectedArray[] = (await wailsApp?.DetectRAIDArrays?.(candidates)) || []
      setDetected(arrays)
    } catch (e) {
      setErr('阵列探测失败：' + getErrorMessage(e))
    } finally {
      setDetecting(false)
    }
  }

  function applyDetectedArray(arr: DetectedArray) {
    const lv = arr.level?.toLowerCase()
    if (lv === 'raid0' || lv === 'raid1' || lv === 'raid5') {
      setLevel(lv)
    }
    if (arr.chunkBytes > 0) {
      setStripeBytes(arr.chunkBytes)
    }
    if (arr.orderedPaths && arr.orderedPaths.length > 0) {
      setDiskPaths(arr.orderedPaths)
    } else if (arr.members && arr.members.length > 0) {
      setDiskPaths(arr.members.map((m) => m.path))
    }
    setErr('')
  }

  async function startRAIDScan() {
    setErr('')
    if (diskPaths.length < 2) {
      setErr('RAID 重组至少需要 2 个成员槽位')
      return
    }
    setStarting(true)
    try {
      await wailsApp?.StartRAIDScan?.({
        level,
        diskPaths,
        stripeBytes,
        mode,
      })
      onStarted?.(`RAID(${level.toUpperCase()}, ${diskPaths.length} 盘)`)
      onClose()
    } catch (e) {
      setErr(String(getErrorMessage(e)))
      setStarting(false)
    }
  }

  return (
    <GenericModal
      title="🎯 RAID 阵列检测与虚拟重组扫描"
      onClose={starting ? () => {} : onClose}
      width={660}
      footer={
        <>
          <button className="btn btn--sm" onClick={runAutoDetect} disabled={detecting || starting}>
            {detecting ? '探测中…' : '自动探测 mdadm 阵列'}
          </button>
          <div style={{ flex: 1 }} />
          <button className="btn btn--sm" onClick={onClose} disabled={starting}>
            取消
          </button>
          <button
            className="btn btn--sm btn--primary"
            onClick={startRAIDScan}
            disabled={starting || diskPaths.length < 2}
          >
            {starting ? '正在启动…' : `启动 ${level.toUpperCase()} 重组扫描`}
          </button>
        </>
      }
    >
      {/* Auto-detect results */}
      {detected !== null && (
        <div style={{ marginBottom: 12 }}>
          {detected.length === 0 ? (
            <div className="banner banner--info" style={{ margin: 0 }}>
              <div className="banner__content">
                <div className="banner__title">未检测到 mdadm 超级块</div>
                <div className="banner__text">
                  说明所选盘可能不是 mdadm RAID 成员，或属于软/硬 RAID
                  需在下方手动指定级别、条带大小与盘序。
                </div>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {detected.map((arr) => (
                <div
                  key={arr.uuid}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '8px 12px',
                    borderRadius: 8,
                    background: 'var(--bg-inset)',
                    border: '1px solid var(--accent-border)',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>
                      {(arr.level || 'RAID').toUpperCase()}
                      {arr.name ? ` · ${arr.name}` : ''}
                    </div>
                    <div className="muted mono" style={{ fontSize: 11 }}>
                      UUID {(arr.uuid || '').slice(0, 12)} · 条带{' '}
                      {Math.round((arr.chunkBytes || 0) / 1024)} KB · 成员{' '}
                      {arr.members?.length || arr.raidDisks} 盘
                    </div>
                  </div>
                  <button
                    className="btn btn--sm btn--primary"
                    onClick={() => applyDetectedArray(arr)}
                  >
                    一键填入配置
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Select member disks */}
      <Field label="1. 选择本机磁盘或添加镜像作为成员盘">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          {realDrives.map((d) => {
            const active = diskPaths.includes(d.path)
            return (
              <button
                key={d.path}
                type="button"
                onClick={() => toggleDrivePath(d.path)}
                style={{
                  padding: '5px 10px',
                  borderRadius: 6,
                  fontSize: 11,
                  cursor: 'pointer',
                  background: active ? 'var(--accent-soft)' : 'var(--bg-inset)',
                  color: active ? 'var(--accent)' : 'var(--text)',
                  border: active ? '1px solid var(--accent-border)' : '1px solid var(--border)',
                }}
              >
                {active ? '✓ ' : '+ '}
                {extractDriveShortCode(d)} ({formatDriveCapacity(d)})
              </button>
            )
          })}
          <button type="button" className="btn btn--sm" onClick={addImageMember}>
            + 添加镜像文件…
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={addMissingSlot}
            title="RAID 5 降级模式允许 1 块缺失盘"
          >
            + 缺失盘占位 (降级)
          </button>
        </div>
      </Field>

      {/* Ordered slots */}
      <Field
        label={`2. 成员盘顺序（当前 ${diskPaths.length} 槽位）`}
        hint="RAID 0 / RAID 5 的盘序必须与原阵列一致，可用上下按钮微调"
      >
        {diskPaths.length === 0 ? (
          <div
            className="muted"
            style={{
              padding: '10px 12px',
              borderRadius: 6,
              border: '1px solid var(--border)',
              background: 'var(--bg-inset)',
              fontSize: 11,
            }}
          >
            尚未添加成员盘 —— 点击上方磁盘/镜像按钮，或点击左下角「自动探测 mdadm 阵列」。
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {diskPaths.map((p, idx) => (
              <div
                key={`${idx}-${p}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 10px',
                  borderRadius: 6,
                  background: 'var(--bg-inset)',
                  border: '1px solid var(--border)',
                  fontSize: 11,
                }}
              >
                <span className="mono muted" style={{ width: 42 }}>
                  Slot {idx}
                </span>
                <span
                  className="mono"
                  style={{
                    flex: 1,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    color: p ? 'var(--text)' : 'var(--warning)',
                  }}
                  title={p || '缺失成员盘（降级模式）'}
                >
                  {p || '（缺失盘 · 降级重建位）'}
                </span>
                <button
                  className="btn btn--sm"
                  onClick={() => moveSlot(idx, -1)}
                  disabled={idx === 0}
                >
                  ↑
                </button>
                <button
                  className="btn btn--sm"
                  onClick={() => moveSlot(idx, 1)}
                  disabled={idx === diskPaths.length - 1}
                >
                  ↓
                </button>
                <button className="btn btn--sm" onClick={() => removeSlot(idx)}>
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </Field>

      {/* RAID params */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
        <Field label="RAID 级别">
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value as 'raid0' | 'raid1' | 'raid5')}
            style={{
              width: '100%',
              padding: '7px 10px',
              borderRadius: 6,
              border: '1px solid var(--border)',
              background: 'var(--bg-inset)',
              color: 'var(--text)',
              fontSize: 12,
            }}
          >
            <option value="raid0">RAID 0（条带）</option>
            <option value="raid1">RAID 1（镜像）</option>
            <option value="raid5">RAID 5（支持单盘降级）</option>
          </select>
        </Field>
        <Field label="条带大小（Stripe）">
          <select
            value={stripeBytes}
            onChange={(e) => setStripeBytes(Number(e.target.value))}
            style={{
              width: '100%',
              padding: '7px 10px',
              borderRadius: 6,
              border: '1px solid var(--border)',
              background: 'var(--bg-inset)',
              color: 'var(--text)',
              fontSize: 12,
            }}
          >
            {STRIPE_PRESETS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="扫描模式">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as 'full' | 'quick' | 'deep')}
            style={{
              width: '100%',
              padding: '7px 10px',
              borderRadius: 6,
              border: '1px solid var(--border)',
              background: 'var(--bg-inset)',
              color: 'var(--text)',
              fontSize: 12,
            }}
          >
            <option value="full">完整扫描</option>
            <option value="quick">快速扫描</option>
            <option value="deep">深度雕刻</option>
          </select>
        </Field>
      </div>

      {err && (
        <div className="banner banner--danger" style={{ margin: '10px 0 0 0' }}>
          <div className="banner__content">
            <div className="banner__title">无法启动 RAID 重组</div>
            <div className="banner__text">{err}</div>
          </div>
        </div>
      )}
    </GenericModal>
  )
}
