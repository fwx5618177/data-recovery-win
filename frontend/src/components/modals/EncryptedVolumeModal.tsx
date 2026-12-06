import React, { useEffect, useState } from 'react'
import { GenericModal, Field, TextInput, getErrorMessage } from '../mobile/ModalPrimitives'
import type { BackendDrive } from '../../drive-adapters'

export type CryptoKind = 'veracrypt' | 'luks' | 'filevault'

export interface EncryptedVolumeModalProps {
  wailsApp: any
  selectedDrive: BackendDrive | null
  initialKind?: CryptoKind
  initialOffsetHex?: string
  onClose: () => void
  onStarted?: (label: string) => void
}

function parseHexBytes(hex: string): number[] | null {
  const clean = hex.replace(/[\s:-]/g, '').replace(/^0x/i, '')
  if (!clean) return []
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) return null
  const out: number[] = []
  for (let i = 0; i < clean.length; i += 2) {
    out.push(parseInt(clean.slice(i, i + 2), 16))
  }
  return out
}

export function EncryptedVolumeModal({
  wailsApp,
  selectedDrive,
  initialKind = 'veracrypt',
  initialOffsetHex = '0',
  onClose,
  onStarted,
}: EncryptedVolumeModalProps) {
  const [kind, setKind] = useState<CryptoKind>(initialKind)
  const [drivePath, setDrivePath] = useState(selectedDrive?.path || '')
  const [offsetHex, setOffsetHex] = useState(initialOffsetHex || '0')
  const [password, setPassword] = useState('')
  const [vcLayout, setVcLayout] = useState<'auto' | 'container' | 'system'>('auto')
  const [pim, setPim] = useState('0')
  const [scanMode, setScanMode] = useState<'full' | 'quick' | 'deep'>('full')

  // FileVault specific
  const [fvUuid, setFvUuid] = useState('')
  const [fvSaltHex, setFvSaltHex] = useState('')
  const [fvIter, setFvIter] = useState('100000')

  const [busy, setBusy] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    const rt = (globalThis as any).runtime
    if (!rt?.EventsOn) return
    const offs: Array<() => void> = []
    const add = (ev: string, fn: (p: any) => void) => {
      const off = rt.EventsOn(ev, fn)
      if (typeof off === 'function') offs.push(off)
    }
    add('vc:trying', (p) => {
      const label = p?.algo || p?.layout || p?.info || ''
      setStatusMsg(label ? `正在派生密钥（VeraCrypt: ${label}）…` : '正在派生 VeraCrypt 密钥…')
    })
    add('luks:keyDeriving', (p) => {
      const info = p?.info || p?.stage || ''
      const progress = p?.total ? ` (${p.tried || 0}/${p.total})` : ''
      setStatusMsg(`正在派生 LUKS 密钥${progress}${info ? ` · ${info}` : ''}…`)
    })
    add('vc:wrongPassword', () => setErr('密码或 PIM 不正确，未能解开 VeraCrypt 卷头。'))
    add('luks:wrongPassword', () => setErr('密码不正确，所有 LUKS keyslot 均未匹配。'))
    return () => {
      for (const off of offs) {
        try {
          off()
        } catch {
          /* noop */
        }
      }
    }
  }, [])

  async function pickSourceFile() {
    try {
      const picked = await wailsApp?.SelectImageFile?.()
      if (picked) setDrivePath(picked)
    } catch (e) {
      setErr('选择文件失败：' + getErrorMessage(e))
    }
  }

  async function submit() {
    setErr('')
    if (!drivePath.trim()) {
      setErr('请先选择目标磁盘路径或加密容器镜像文件')
      return
    }
    if (!password) {
      setErr('请输入卷密码')
      return
    }

    setBusy(true)
    setStatusMsg('正在派生主密钥（PBKDF2 / Argon2id 耗时约 2-15 秒，请稍候）…')

    try {
      const cleanPath = drivePath.trim()
      const cleanOffset = offsetHex.trim().replace(/^0x/i, '') || '0'

      if (kind === 'veracrypt') {
        const pimNum = Math.max(0, parseInt(pim || '0', 10) || 0)
        if (vcLayout === 'auto') {
          await wailsApp?.UnlockVeraCryptAutoAndScan?.(
            cleanPath,
            cleanOffset,
            password,
            pimNum,
            scanMode,
          )
        } else if (vcLayout === 'system') {
          await wailsApp?.UnlockVeraCryptSystemEncryptionAndScan?.(
            cleanPath,
            cleanOffset,
            password,
            pimNum,
            scanMode,
          )
        } else if (pimNum > 0) {
          await wailsApp?.UnlockVeraCryptAndScanWithPIM?.(
            cleanPath,
            cleanOffset,
            password,
            pimNum,
            scanMode,
          )
        } else {
          await wailsApp?.UnlockVeraCryptAndScan?.(cleanPath, cleanOffset, password, scanMode)
        }
        onStarted?.(`${cleanPath} (VeraCrypt 已解锁)`)
        onClose()
        return
      }

      if (kind === 'luks') {
        await wailsApp?.UnlockLUKSAndScan?.(cleanPath, cleanOffset, password, scanMode)
        onStarted?.(`${cleanPath} (LUKS 已解锁)`)
        onClose()
        return
      }

      // FileVault (APFS)
      if (!fvUuid.trim()) {
        setErr('请输入目标 APFS 加密卷的 UUID（32 位十六进制或标准 UUID）')
        setBusy(false)
        setStatusMsg('')
        return
      }
      const saltBytes = parseHexBytes(fvSaltHex)
      if (saltBytes === null) {
        setErr('Salt 必须是合法的十六进制字节串（偶数位 0-9 / a-f）')
        setBusy(false)
        setStatusMsg('')
        return
      }
      const iterNum = Math.max(1, parseInt(fvIter || '100000', 10) || 100000)
      await wailsApp?.UnlockFileVaultVolume?.(
        cleanPath,
        fvUuid.trim(),
        password,
        saltBytes,
        iterNum,
      )
      setStatusMsg('FileVault VEK 注入成功，正在启动 APFS 解密扫描…')
      await wailsApp?.StartScan?.(cleanPath, scanMode)
      onStarted?.(`${cleanPath} (FileVault 已解锁)`)
      onClose()
    } catch (e) {
      setErr(String(getErrorMessage(e)))
      setStatusMsg('')
      setBusy(false)
    }
  }

  const tabStyle = (active: boolean): React.CSSProperties => ({
    flex: 1,
    padding: '7px 10px',
    borderRadius: 6,
    fontSize: 12,
    fontWeight: active ? 600 : 500,
    cursor: busy ? 'not-allowed' : 'pointer',
    background: active ? 'var(--accent-soft)' : 'var(--bg-inset)',
    color: active ? 'var(--accent)' : 'var(--text-muted)',
    border: active ? '1px solid var(--accent-border)' : '1px solid var(--border)',
  })

  return (
    <GenericModal
      title="🔐 加密卷解锁与扫描（VeraCrypt / LUKS / FileVault）"
      onClose={busy ? () => {} : onClose}
      width={580}
      footer={
        <>
          <button className="btn btn--sm" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            className="btn btn--sm btn--primary"
            onClick={submit}
            disabled={busy || !drivePath.trim() || !password}
          >
            {busy ? '正在解锁…' : '解锁并开始扫描'}
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        <button
          type="button"
          style={tabStyle(kind === 'veracrypt')}
          disabled={busy}
          onClick={() => {
            setKind('veracrypt')
            setErr('')
          }}
        >
          VeraCrypt / TC
        </button>
        <button
          type="button"
          style={tabStyle(kind === 'luks')}
          disabled={busy}
          onClick={() => {
            setKind('luks')
            setErr('')
          }}
        >
          LUKS1 / LUKS2
        </button>
        <button
          type="button"
          style={tabStyle(kind === 'filevault')}
          disabled={busy}
          onClick={() => {
            setKind('filevault')
            setErr('')
          }}
        >
          macOS FileVault
        </button>
      </div>

      <Field
        label="磁盘设备路径或容器镜像"
        hint="支持物理设备（如 /dev/rdisk2、\\\\.\\PhysicalDrive1）或 .img / .hc / .tc 镜像文件"
      >
        <div style={{ display: 'flex', gap: 8 }}>
          <TextInput
            value={drivePath}
            onChange={setDrivePath}
            placeholder="/path/to/container.hc 或设备路径"
            disabled={busy}
          />
          <button className="btn btn--sm" onClick={pickSourceFile} disabled={busy}>
            选镜像…
          </button>
        </div>
      </Field>

      {kind !== 'filevault' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="卷起始偏移（Hex 字节）" hint="整盘或独立容器填 0">
            <TextInput value={offsetHex} onChange={setOffsetHex} placeholder="0" disabled={busy} />
          </Field>
          <Field label="解锁后扫描模式">
            <select
              value={scanMode}
              onChange={(e) => setScanMode(e.target.value as 'full' | 'quick' | 'deep')}
              disabled={busy}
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
              <option value="full">完整扫描（目录树 + 深度雕刻）</option>
              <option value="quick">快速扫描（仅文件系统目录）</option>
              <option value="deep">深度雕刻（全签名扫描）</option>
            </select>
          </Field>
        </div>
      )}

      {kind === 'veracrypt' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label="加密卷类型" hint="不确定时选自动检测">
            <select
              value={vcLayout}
              onChange={(e) => setVcLayout(e.target.value as 'auto' | 'container' | 'system')}
              disabled={busy}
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
              <option value="auto">自动检测（容器 → 系统加密）</option>
              <option value="container">标准容器 / 加密分区</option>
              <option value="system">Windows 系统全盘加密</option>
            </select>
          </Field>
          <Field label="PIM（可选）" hint="创建时未自定义填 0">
            <TextInput value={pim} onChange={setPim} placeholder="0" disabled={busy} />
          </Field>
        </div>
      )}

      {kind === 'filevault' && (
        <>
          <Field label="APFS Volume UUID" hint="可通过 diskutil apfs list 查看加密卷 UUID">
            <TextInput
              value={fvUuid}
              onChange={setFvUuid}
              placeholder="XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX"
              disabled={busy}
            />
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
            <Field label="PreBoot Salt（Hex，可选）" hint="来自 PreBoot plist，留空传空字节">
              <TextInput
                value={fvSaltHex}
                onChange={setFvSaltHex}
                placeholder="例如 0a1b2c3d..."
                disabled={busy}
              />
            </Field>
            <Field label="PBKDF2 迭代次数">
              <TextInput value={fvIter} onChange={setFvIter} placeholder="100000" disabled={busy} />
            </Field>
          </div>
        </>
      )}

      <Field label="卷密码" hint="仅在本地内存中用于主密钥派生，扫描结束立即擦除内存">
        <TextInput
          value={password}
          onChange={setPassword}
          type="password"
          placeholder="输入解密密码"
          disabled={busy}
        />
      </Field>

      {statusMsg && (
        <div className="banner banner--info" style={{ margin: '10px 0 0 0' }}>
          <div className="banner__content">
            <div className="banner__title">正在处理</div>
            <div className="banner__text">{statusMsg}</div>
          </div>
        </div>
      )}

      {err && (
        <div className="banner banner--danger" style={{ margin: '10px 0 0 0' }}>
          <div className="banner__content">
            <div className="banner__title">解锁失败</div>
            <div className="banner__text">{err}</div>
          </div>
        </div>
      )}
    </GenericModal>
  )
}
