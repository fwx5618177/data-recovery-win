import React, { useEffect, useState } from 'react'
import { toast } from '../../toast'
import { Field, GenericModal, ModalProps, TextInput, getErrorMessage } from './ModalPrimitives'

export function CloudBackupsModal({ wailsApp, onClose, onStartedScan }: ModalProps) {
  const [loading, setLoading] = useState(true)
  const [roots, setRoots] = useState<any[]>([])
  const [hits, setHits] = useState<any[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const r = await wailsApp?.DiscoverCloudSyncRoots?.()
        const h = await wailsApp?.ScanCloudForBackups?.()
        if (cancelled) return
        setRoots(r || [])
        setHits(h || [])
      } catch (err) {
        if (!cancelled) setError(String(getErrorMessage(err)))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [wailsApp])

  async function startScanForHit(hit: any) {
    try {
      if (hit.kind === 'iOS-MobileSync') {
        const pwd = globalThis.prompt?.('加密备份密码（明文备份留空）：', '') || ''
        await wailsApp?.StartIOSBackupScan?.(hit.path, pwd)
      } else if (hit.kind === 'Android-AB') {
        const info = await wailsApp?.InspectAndroidBackup?.(hit.path)
        const pwd = info?.encrypted ? globalThis.prompt?.('.ab 加密备份密码：', '') || '' : ''
        await wailsApp?.StartAndroidBackupScan?.(hit.path, pwd)
      }
      onStartedScan?.(hit)
      onClose()
    } catch (err) {
      toast.error('启动扫描失败: ' + getErrorMessage(err))
    }
  }

  return (
    <GenericModal
      title="☁️ 云盘备份发现"
      onClose={onClose}
      width={700}
      footer={
        <button className="btn btn--sm" onClick={onClose}>
          关闭
        </button>
      }
    >
      {loading && <div className="muted">正在扫云盘同步根…</div>}
      {error && (
        <div className="banner banner--danger" style={{ margin: 0 }}>
          <div className="banner__content">
            <div className="banner__title">扫描失败</div>
            <div className="banner__text">{error}</div>
          </div>
        </div>
      )}

      {!loading && !error && (
        <>
          <div style={{ fontSize: 12, marginBottom: 12 }}>
            <b>已发现的云同步根</b>（{roots.length}）：
          </div>
          {roots.length === 0 ? (
            <div className="muted" style={{ marginBottom: 16, fontSize: 12 }}>
              未找到任何云盘客户端的本地同步文件夹。
              <div style={{ marginTop: 6 }}>
                若你装了 iCloud Drive / OneDrive / Google Drive / Dropbox 桌面版，
                确保它们已同步过文件到本地（云端备份要先下载到本地我们才能扫到）。
              </div>
            </div>
          ) : (
            <ul style={{ margin: '0 0 16px 0', padding: 0, listStyle: 'none', fontSize: 12 }}>
              {roots.map((r, i) => (
                <li
                  key={i}
                  style={{ padding: '4px 0', boxShadow: 'inset 0 -1px 0 0 var(--border)' }}
                >
                  <span className="badge badge--success" style={{ marginRight: 8, fontSize: 10 }}>
                    {r.provider}
                  </span>
                  <span className="mono" style={{ fontSize: 11 }}>
                    {r.path}
                  </span>
                  <div className="muted" style={{ fontSize: 10, marginLeft: 60, marginTop: 2 }}>
                    {r.reason}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div style={{ fontSize: 12, marginBottom: 8 }}>
            <b>找到的 iOS / Android 备份</b>（{hits.length}）：
          </div>
          {hits.length === 0 ? (
            <div className="muted" style={{ fontSize: 12 }}>
              {roots.length > 0
                ? '云盘里没找到可识别的 iOS Manifest.plist 或 Android .ab 文件。'
                : '无云盘 → 无备份候选。'}
            </div>
          ) : (
            <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ boxShadow: 'inset 0 -1px 0 0 var(--border)' }}>
                  <th style={{ textAlign: 'left', padding: '6px 4px' }}>类型</th>
                  <th style={{ textAlign: 'left', padding: '6px 4px' }}>云端</th>
                  <th style={{ textAlign: 'left', padding: '6px 4px' }}>路径</th>
                  <th style={{ textAlign: 'right', padding: '6px 4px' }}>大小</th>
                  <th style={{ padding: '6px 4px' }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {hits.map((h, i) => (
                  <tr key={i} style={{ boxShadow: 'inset 0 -1px 0 0 var(--border)' }}>
                    <td style={{ padding: '6px 4px' }}>
                      {h.kind === 'iOS-MobileSync' ? '📱 iOS' : '🤖 Android'}
                    </td>
                    <td style={{ padding: '6px 4px' }}>{h.provider}</td>
                    <td
                      className="mono"
                      style={{
                        padding: '6px 4px',
                        fontSize: 11,
                        maxWidth: 280,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                      title={h.path}
                    >
                      {h.path}
                    </td>
                    <td
                      style={{
                        padding: '6px 4px',
                        textAlign: 'right',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {(h.sizeBytes / 1024 / 1024).toFixed(1)} MB
                    </td>
                    <td style={{ padding: '6px 4px', textAlign: 'center' }}>
                      <button
                        className="btn btn--sm btn--primary"
                        onClick={() => startScanForHit(h)}
                        title="启动扫描这个备份"
                      >
                        🔍 扫描
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </GenericModal>
  )
}

// =============================================================================
// 2. NASScanModal —— mDNS 自动发现 + 共享列表浏览 + SMB / NFS 扫描
// =============================================================================

interface DiscoveredNAS {
  kind: string
  host: string
  ip: string
  port: number
  instance: string
}

export function NASScanModal({ kind, wailsApp, onClose, onStarted }: ModalProps) {
  const [proto, setProto] = useState<'smb' | 'nfs'>(kind === 'nfs' ? 'nfs' : 'smb')
  const isSMB = proto === 'smb'
  const [host, setHost] = useState('')
  const [port, setPort] = useState(isSMB ? '445' : '0')
  const [user, setUser] = useState('')
  const [pwd, setPwd] = useState('')
  const [domain, setDomain] = useState('')
  const [shareText, setShareText] = useState('')

  const [discovering, setDiscovering] = useState(false)
  const [discovered, setDiscovered] = useState<DiscoveredNAS[] | null>(null)

  const [listingShares, setListingShares] = useState(false)
  const [availableShares, setAvailableShares] = useState<string[]>([])
  const [selectedShares, setSelectedShares] = useState<string[]>([])

  const [submitting, setSubmitting] = useState(false)
  const [err, setErr] = useState('')

  async function discoverLAN() {
    setErr('')
    setDiscovering(true)
    try {
      const svcs: DiscoveredNAS[] = (await wailsApp?.DiscoverNASServices?.(3)) || []
      setDiscovered(svcs)
    } catch (e) {
      setErr('局域网发现失败：' + getErrorMessage(e))
    } finally {
      setDiscovering(false)
    }
  }

  function applyDiscovered(svc: DiscoveredNAS) {
    setHost(svc.ip || svc.host)
    if (svc.kind === 'nfs') {
      setProto('nfs')
      setPort(String(svc.port || 0))
    } else if (svc.kind === 'smb') {
      setProto('smb')
      setPort(String(svc.port || 445))
    }
    setAvailableShares([])
    setSelectedShares([])
  }

  async function fetchShares() {
    if (!host.trim()) {
      setErr('请先填写 NAS 主机 IP 或主机名')
      return
    }
    setErr('')
    setListingShares(true)
    try {
      if (isSMB) {
        const portNum = parseInt(port || '445', 10) || 445
        const list: string[] =
          (await wailsApp?.SMBListShares?.(host.trim(), portNum, user, pwd, domain)) || []
        setAvailableShares(list)
        if (list.length === 0) {
          toast.info('已连接 SMB 服务器，但未返回可见共享目录（可手动填写共享名）')
        }
      } else {
        const nfsPortNum = parseInt(port || '0', 10) || 0
        const list: string[] =
          (await wailsApp?.NFSListExports?.(host.trim(), nfsPortNum, 0, 0, 0)) || []
        setAvailableShares(list)
        if (list.length === 0) {
          toast.info('NFS 服务器未返回 export 列表（企业 NAS 常关闭导出列表，请手动填写路径）')
        }
      }
    } catch (e) {
      setErr(
        (isSMB ? '获取 SMB 共享列表失败：' : '获取 NFS Export 列表失败：') + getErrorMessage(e),
      )
    } finally {
      setListingShares(false)
    }
  }

  function toggleShare(name: string) {
    setSelectedShares((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name],
    )
  }

  async function submit() {
    setSubmitting(true)
    setErr('')
    try {
      const manualEntries = shareText
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter(Boolean)
      const targets = Array.from(new Set([...selectedShares, ...manualEntries]))

      if (isSMB) {
        const portNum = parseInt(port || '445', 10) || 445
        await wailsApp?.StartSMBScan?.({
          host: host.trim(),
          port: portNum,
          user,
          password: pwd,
          domain,
          shares: targets,
          maxDepth: 50,
          maxFiles: 1000000,
        })
      } else {
        const nfsPortNum = parseInt(port || '0', 10) || 0
        await wailsApp?.StartNFSScan?.({
          host: host.trim(),
          nfsPort: nfsPortNum,
          mountPort: 0,
          uid: 0,
          gid: 0,
          exports: targets,
          maxDepth: 50,
          maxFiles: 1000000,
        })
      }
      onStarted?.()
      onClose()
    } catch (e) {
      setErr(String(getErrorMessage(e)))
      setSubmitting(false)
    }
  }

  return (
    <GenericModal
      title={isSMB ? '📡 NAS SMB 共享扫描' : '📡 NAS NFSv3 共享扫描'}
      onClose={submitting ? () => {} : onClose}
      width={580}
      footer={
        <>
          <button
            className="btn btn--sm"
            onClick={discoverLAN}
            disabled={discovering || submitting}
          >
            {discovering ? '局域网探测中…' : '🔍 局域网自动发现 NAS'}
          </button>
          <div style={{ flex: 1 }} />
          <button className="btn btn--sm" onClick={onClose} disabled={submitting}>
            取消
          </button>
          <button
            className="btn btn--sm btn--primary"
            onClick={submit}
            disabled={!host.trim() || submitting}
          >
            {submitting ? '启动中…' : '开始扫描'}
          </button>
        </>
      }
    >
      {/* Protocol switch */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        {(['smb', 'nfs'] as const).map((p) => {
          const active = proto === p
          return (
            <button
              key={p}
              type="button"
              disabled={submitting}
              onClick={() => {
                setProto(p)
                setPort(p === 'smb' ? '445' : '0')
                setAvailableShares([])
                setSelectedShares([])
                setErr('')
              }}
              style={{
                flex: 1,
                padding: '6px 10px',
                borderRadius: 6,
                fontSize: 12,
                fontWeight: active ? 600 : 500,
                cursor: 'pointer',
                background: active ? 'var(--accent-soft)' : 'var(--bg-inset)',
                color: active ? 'var(--accent)' : 'var(--text-muted)',
                border: active ? '1px solid var(--accent-border)' : '1px solid var(--border)',
              }}
            >
              {p === 'smb' ? 'SMB / CIFS（默认 445）' : 'NFS v3（Portmap 自动发现）'}
            </button>
          )
        })}
      </div>

      {/* mDNS Discovery Results */}
      {discovered !== null && (
        <div style={{ marginBottom: 12 }}>
          {discovered.length === 0 ? (
            <div className="muted" style={{ fontSize: 11 }}>
              未在当前局域网发现广播 mDNS 的 SMB/NFS 设备，请直接填写主机 IP。
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {discovered.map((svc, idx) => (
                <button
                  key={`${svc.ip}-${svc.port}-${idx}`}
                  type="button"
                  onClick={() => applyDiscovered(svc)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 6,
                    fontSize: 11,
                    cursor: 'pointer',
                    background: 'var(--bg-inset)',
                    color: 'var(--text)',
                    border: '1px solid var(--accent-border)',
                  }}
                >
                  <span style={{ fontWeight: 700, color: 'var(--accent)', marginRight: 6 }}>
                    {svc.kind.toUpperCase()}
                  </span>
                  <span>{svc.instance || svc.host}</span>
                  <span className="mono muted" style={{ marginLeft: 6 }}>
                    {svc.ip}:{svc.port}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '3fr 1fr', gap: 10 }}>
        <Field label="NAS 主机" hint="IP 或主机名（如 192.168.1.10 / nas.local）">
          <TextInput
            value={host}
            onChange={setHost}
            placeholder="192.168.1.10"
            disabled={submitting}
          />
        </Field>
        <Field label="端口" hint={isSMB ? '默认 445' : '0 = 自动'}>
          <TextInput
            value={port}
            onChange={setPort}
            placeholder={isSMB ? '445' : '0'}
            disabled={submitting}
          />
        </Field>
      </div>

      {isSMB && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          <Field label="用户名" hint="匿名访问留空">
            <TextInput
              value={user}
              onChange={setUser}
              placeholder="（留空匿名）"
              disabled={submitting}
            />
          </Field>
          <Field label="密码">
            <TextInput
              value={pwd}
              onChange={setPwd}
              type="password"
              placeholder="密码"
              disabled={submitting}
            />
          </Field>
          <Field label="域（可选）">
            <TextInput
              value={domain}
              onChange={setDomain}
              placeholder="WORKGROUP"
              disabled={submitting}
            />
          </Field>
        </div>
      )}

      <Field
        label={isSMB ? '目标共享目录（Share）' : '目标导出路径（Export）'}
        hint={
          isSMB
            ? '可先点右侧「列出可用共享」勾选，或手填多个共享名（逗号分隔）；留空将扫描全部可读共享'
            : '可先点右侧「列出 Export」勾选，或手填路径（如 /volume1/backup）'
        }
      >
        <div style={{ display: 'flex', gap: 8 }}>
          <TextInput
            value={shareText}
            onChange={setShareText}
            placeholder={isSMB ? 'Public, Backup' : '/volume1/backup'}
            disabled={submitting}
          />
          <button
            type="button"
            className="btn btn--sm"
            onClick={fetchShares}
            disabled={!host.trim() || listingShares || submitting}
          >
            {listingShares ? '查询中…' : isSMB ? '列出可用共享' : '列出 Export'}
          </button>
        </div>
      </Field>

      {availableShares.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <div className="muted" style={{ fontSize: 11, marginBottom: 6 }}>
            点击勾选要扫描的{isSMB ? '共享目录' : '导出路径'}（已选 {selectedShares.length} 项）：
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {availableShares.map((item) => {
              const active = selectedShares.includes(item)
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => toggleShare(item)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 6,
                    fontSize: 11,
                    cursor: 'pointer',
                    background: active ? 'var(--accent-soft)' : 'var(--bg-inset)',
                    color: active ? 'var(--accent)' : 'var(--text)',
                    border: active ? '1px solid var(--accent-border)' : '1px solid var(--border)',
                  }}
                >
                  {active ? '✓ ' : '+ '}
                  {item}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {err && (
        <div className="banner banner--danger" style={{ margin: '8px 0 0 0' }}>
          <div className="banner__content">
            <div className="banner__title">操作失败</div>
            <div className="banner__text">{err}</div>
          </div>
        </div>
      )}
      <div className="muted" style={{ fontSize: 11, marginTop: 10 }}>
        启动后扫描进度会实时出现在工作台；如需中途停止，可在工作台点击「停止扫描」。
      </div>
    </GenericModal>
  )
}
