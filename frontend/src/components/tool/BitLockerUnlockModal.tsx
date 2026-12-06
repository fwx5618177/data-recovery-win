import React, { useEffect, useState } from 'react'
import { Lock, Check, AlertTriangle } from 'lucide-react'

export interface BitLockerUnlockModalProps {
  volume: any
  wailsApp?: any
  onCancel: () => void
  onSubmit: (mode: 'recovery' | 'memory', value: string) => void
}

export function BitLockerUnlockModal({
  volume,
  wailsApp,
  onCancel,
  onSubmit,
}: BitLockerUnlockModalProps) {
  const [mode, setMode] = useState<'recovery' | 'memory'>('recovery')
  const [key, setKey] = useState('')
  const [memPath, setMemPath] = useState('')
  const [protectors, setProtectors] = useState<any[] | null>(null)

  const digits = key.replace(/\D/g, '')
  const recoveryValid = digits.length === 48
  const memoryValid = memPath.trim() !== ''

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const ns: any =
          wailsApp ?? (window as any).go?.appcore?.App ?? (window as any).go?.main?.App
        if (ns?.SummarizeBitLockerProtectors) {
          const list = await ns.SummarizeBitLockerProtectors(
            volume.drivePath,
            Number(volume.offset || 0).toString(16),
          )
          if (!cancelled) setProtectors(Array.isArray(list) ? list : [])
        } else {
          setProtectors([])
        }
      } catch {
        if (!cancelled) setProtectors([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [volume.drivePath, volume.offset, wailsApp])

  const tabBtn = (active: boolean): React.CSSProperties => ({
    padding: '6px 12px',
    border: active ? '1px solid var(--accent)' : '1px solid var(--border)',
    background: active ? 'var(--accent-soft)' : 'transparent',
    color: active ? 'var(--accent)' : 'var(--text-muted)',
    borderRadius: 6,
    cursor: 'pointer',
    fontSize: 12,
    fontWeight: active ? 600 : 400,
  })

  return (
    <div
      className="modal-backdrop"
      onClick={onCancel}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.55)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 920,
      }}
    >
      <div
        className="card"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 600,
          width: '92%',
          padding: 20,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div
          style={{
            fontSize: 'var(--text-xl)',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <Lock size={19} style={{ color: 'var(--accent)' }} />
          解锁 BitLocker 卷
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button style={tabBtn(mode === 'recovery')} onClick={() => setMode('recovery')}>
            48 位恢复密钥 (Recovery Key)
          </button>
          <button style={tabBtn(mode === 'memory')} onClick={() => setMode('memory')}>
            内存镜像 / hiberfil.sys (TPM)
          </button>
        </div>

        <div className="muted" style={{ fontSize: 11, wordBreak: 'break-all' }}>
          目标：<span className="mono">{volume.drivePath}</span> @ 0x
          {Number(volume.offset || 0).toString(16)}
          {volume.uuid ? ` · UUID ${volume.uuid}` : ''}
        </div>

        {protectors === null && (
          <div className="muted" style={{ fontSize: 11 }}>
            正在读取卷保护器清单…
          </div>
        )}

        {Array.isArray(protectors) && protectors.length > 0 && (
          <div
            style={{
              padding: '8px 12px',
              background: 'var(--bg-surface-2)',
              border: '1px solid var(--border)',
              borderRadius: 6,
              fontSize: 12,
            }}
          >
            <div style={{ fontWeight: 600, marginBottom: 4 }}>卷上配置的保护器：</div>
            {protectors.map((p, i) => (
              <div key={i} style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                {p.solvable ? (
                  <Check size={14} style={{ color: 'var(--success)', flexShrink: 0 }} />
                ) : (
                  <AlertTriangle size={14} style={{ color: 'var(--warning)', flexShrink: 0 }} />
                )}
                <b>{p.kind}</b>
                <span className="muted ellipsis" style={{ minWidth: 0 }} title={p.hint}>
                  — {p.hint}
                </span>
              </div>
            ))}
          </div>
        )}

        {mode === 'recovery' ? (
          <>
            <div className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
              输入 48 位 BitLocker 恢复密钥。本工具仅在内存中派生 VMK → FVEK，不写盘、不联网。
            </div>
            <textarea
              autoFocus
              rows={3}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="例：123456-234567-345678-456789-567890-678901-789012-890123"
              className="mono"
              style={{
                fontSize: 13,
                padding: 10,
                borderRadius: 6,
                border: '1px solid var(--border)',
                background: 'var(--bg-inset)',
                resize: 'vertical',
                width: '100%',
              }}
            />
            <div className="muted" style={{ fontSize: 11 }}>
              已输入 {digits.length}/48 位数字（连字符、空格和换行将自动忽略）。密钥派生需耗时约 1–2
              秒。
            </div>
          </>
        ) : (
          <>
            <div className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
              针对 <b>TPM-only / TPM+PIN</b> 卷，如果能从原机提取{' '}
              <span className="mono">hiberfil.sys</span> 或内存 dump（winpmem / DumpIt / .vmem），
              本工具可在内存镜像中搜索驻留的 VMK 并透明解密扫描。
            </div>
            <input
              autoFocus
              type="text"
              value={memPath}
              onChange={(e) => setMemPath(e.target.value)}
              placeholder="C:\hiberfil.sys 或 /path/to/memory.dump"
              className="mono"
              style={{
                fontSize: 13,
                padding: 10,
                borderRadius: 6,
                border: '1px solid var(--border)',
                background: 'var(--bg-inset)',
                width: '100%',
              }}
            />
          </>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          <button className="btn btn--ghost" onClick={onCancel}>
            取消
          </button>
          {mode === 'recovery' ? (
            <button
              className="btn btn--primary"
              disabled={!recoveryValid}
              onClick={() => onSubmit('recovery', key)}
            >
              解锁并扫描
            </button>
          ) : (
            <button
              className="btn btn--primary"
              disabled={!memoryValid}
              onClick={() => onSubmit('memory', memPath)}
            >
              扫内存找 VMK 并扫描
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
