import React, { useEffect, useState } from 'react'
import { toast } from '../../toast'
import { Field, GenericModal, ModalProps, TextInput, getErrorMessage } from './ModalPrimitives'

export function AndroidDumpModal({ wailsApp, outputDir, onClose, onStarted }: ModalProps) {
  const [phase, setPhase] = useState('input') // input → checking → ready → running → done
  const [serial, setSerial] = useState('')
  const [parts, setParts] = useState<any>(null)
  const [selPart, setSelPart] = useState<any>(null)
  const [outImg, setOutImg] = useState('')
  const [err, setErr] = useState('')
  const [dumpedBytes, setDumpedBytes] = useState(0)

  // dump 进度事件（mtp:dumpProgress）
  useEffect(() => {
    if (phase !== 'running') return
    if (!(globalThis as any).runtime?.EventsOn) return
    const un = (globalThis as any).runtime.EventsOn('mtp:dumpProgress', (b: any) => {
      setDumpedBytes(typeof b === 'number' ? b : Number(b) || 0)
    })
    const unDone = (globalThis as any).runtime.EventsOn('mtp:dumpCompleted', () => {
      setPhase('done')
    })
    const unErr = (globalThis as any).runtime.EventsOn('mtp:dumpError', (e: any) => {
      setErr(String(getErrorMessage(e)))
      setPhase('input')
    })
    return () => {
      un?.()
      unDone?.()
      unErr?.()
    }
  }, [phase])

  async function checkAndList() {
    setErr('')
    setPhase('checking')
    try {
      const rooted = await wailsApp?.AndroidIsRooted?.(serial)
      if (!rooted) throw new Error('设备未 root（adb shell su -c id 没返回 uid=0）')
      const list = await wailsApp?.AndroidListPartitions?.(serial)
      if (!list || list.length === 0)
        throw new Error('没找到分区（设备可能不支持 /dev/block/by-name/）')
      setParts(list)
      // 默认选 userdata（多数情况这是用户最关心的）
      const userdata = list.find((p: any) => p.name === 'userdata')
      setSelPart(userdata || list[0])
      setOutImg(`${outputDir || ''}/${userdata?.name || list[0].name}.img`)
      setPhase('ready')
    } catch (e) {
      setErr(String(getErrorMessage(e)))
      setPhase('input')
    }
  }

  async function startDump() {
    if (!selPart || !outImg) return
    setErr('')
    setDumpedBytes(0)
    setPhase('running')
    try {
      await wailsApp?.AndroidDumpPartitionAndScan?.(serial, selPart.blockNode, outImg, 'full')
      onStarted?.()
    } catch (e) {
      setErr(String(getErrorMessage(e)))
      setPhase('input')
    }
  }

  const pctDumped =
    selPart && selPart.sizeBytes > 0 ? Math.min(100, (dumpedBytes / selPart.sizeBytes) * 100) : 0

  return (
    <GenericModal
      title="💽 Android root 块级 dump"
      onClose={onClose}
      width={620}
      footer={
        <>
          <button className="btn btn--sm" onClick={onClose}>
            {phase === 'running' ? '后台继续' : '关闭'}
          </button>
          {phase === 'input' && (
            <button className="btn btn--sm btn--primary" onClick={checkAndList} disabled={!serial}>
              检测 + 列分区
            </button>
          )}
          {phase === 'ready' && (
            <button
              className="btn btn--sm btn--primary"
              onClick={startDump}
              disabled={!selPart || !outImg}
            >
              开始 dump
            </button>
          )}
        </>
      }
    >
      {phase === 'input' && (
        <>
          <div className="muted" style={{ fontSize: 11, marginBottom: 12 }}>
            前提：设备 root + 已 grant root（手机弹 'Allow Root Access' 时点允许）。
          </div>
          <Field
            label="Android 设备 serial"
            hint="adb devices 列出的（如 ABCDEF1234 或 192.168.1.5:5555）"
          >
            <TextInput value={serial} onChange={setSerial} placeholder="ABCDEF1234" />
          </Field>
        </>
      )}

      {phase === 'checking' && <div className="muted">检测 root + 列分区中…</div>}

      {phase === 'ready' && parts && (
        <>
          <Field label="选分区">
            <select
              value={selPart?.blockNode || ''}
              onChange={(e: any) => {
                const p = parts.find((x: any) => x.blockNode === e.target.value)
                setSelPart(p)
                if (p) setOutImg(`${outputDir || ''}/${p.name}.img`)
              }}
              style={{
                width: '100%',
                padding: '6px 10px',
                border: '1px solid var(--border)',
                borderRadius: 6,
                background: 'var(--bg-surface)',
                color: 'var(--text)',
                fontSize: 13,
              }}
            >
              {parts.map((p: any) => (
                <option key={p.blockNode} value={p.blockNode}>
                  {p.name} — {(p.sizeBytes / 1024 / 1024 / 1024).toFixed(2)} GB ({p.blockNode})
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="输出镜像路径 (.img)"
            hint="必须**不同**物理盘（若手机 /sdcard 在外置盘，本路径必须是另一块盘）"
          >
            <TextInput value={outImg} onChange={setOutImg} placeholder="~/userdata.img" />
          </Field>
          <div className="muted" style={{ fontSize: 11 }}>
            预计{' '}
            {selPart && selPart.sizeBytes > 0
              ? `${(selPart.sizeBytes / 1024 / 1024 / 1024).toFixed(1)} GB / ~${Math.ceil(
                  selPart.sizeBytes / (35 * 1024 * 1024),
                )} 秒（USB 3 估算 35 MB/s）`
              : '未知'}
            。dump 完成后会自动启动镜像扫描。
          </div>
        </>
      )}

      {(phase === 'running' || phase === 'done') && (
        <>
          <div style={{ fontSize: 13, marginBottom: 8 }}>
            <b>{selPart?.name}</b> →{' '}
            <span className="mono" style={{ fontSize: 11 }}>
              {outImg}
            </span>
          </div>
          <div className="progress" style={{ position: 'relative', height: 16 }}>
            <div className="progress__fill" style={{ width: `${pctDumped}%` }} />
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 11,
                fontWeight: 600,
                color: pctDumped > 50 ? 'white' : 'var(--text)',
              }}
            >
              {pctDumped.toFixed(1)}% · {(dumpedBytes / 1024 / 1024).toFixed(1)} MB
            </div>
          </div>
          {phase === 'done' && (
            <div className="banner banner--success" style={{ margin: '12px 0 0 0' }}>
              <div className="banner__content">
                <div className="banner__title">✅ dump 完成</div>
                <div className="banner__text">已自动启动镜像扫描；详见主面板进度</div>
              </div>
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

// =============================================================================
// 4. IOSBackupModal —— iOS libimobiledevice 直连备份触发（含 pair 状态 + 进度）
// =============================================================================

export function ADBPullModal({ wailsApp, outputDir, onClose, onStarted }: ModalProps) {
  const [phase, setPhase] = useState('loading') // loading → input → starting
  const [devs, setDevs] = useState<any[]>([])
  const [serial, setSerial] = useState('')
  const [src, setSrc] = useState('/sdcard/DCIM')
  const [dst, setDst] = useState(outputDir || '')
  const [err, setErr] = useState('')
  // v2.8.29: adb 未装走专门的 banner，不挤在普通"失败"信息里
  const [adbMissing, setAdbMissing] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const status = await wailsApp?.MTPCheck?.()
        if (cancelled) return
        if (!status?.available) {
          setAdbMissing(true)
          setPhase('input')
          return
        }
        const list = await wailsApp?.MTPListDevices?.()
        if (cancelled) return
        setDevs(list || [])
        if (list?.[0]) setSerial(list[0].serial)
        setPhase('input')
      } catch (e) {
        if (!cancelled) {
          setErr(String(getErrorMessage(e)))
          setPhase('input')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [wailsApp])

  async function start() {
    setErr('')
    setPhase('starting')
    try {
      await wailsApp?.MTPPullDirectoryAndScan?.(serial, src, dst, 'full')
      onStarted?.()
      onClose()
    } catch (e) {
      setErr(String(getErrorMessage(e)))
      setPhase('input')
    }
  }

  const COMMON_PATHS = [
    '/sdcard/DCIM',
    '/sdcard/Pictures',
    '/sdcard/Download',
    '/sdcard/WhatsApp',
    '/sdcard/Documents',
    '/sdcard',
  ]

  return (
    <GenericModal
      title="📂 ADB 拉手机目录"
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
            disabled={!serial || !src || !dst || phase === 'starting'}
          >
            {phase === 'starting' ? '启动中…' : '开始 pull + 扫描'}
          </button>
        </>
      }
    >
      {phase === 'loading' && <div className="muted">检测 adb + 列设备…</div>}
      {phase !== 'loading' && adbMissing && (
        <div className="banner banner--danger" style={{ margin: '0 0 12px 0' }}>
          <div className="banner__content">
            <div className="banner__title">
              adb 未安装 —— Android 拉文件需要 Google 官方 Platform Tools
            </div>
            <div className="banner__text" style={{ whiteSpace: 'pre-line', lineHeight: 1.7 }}>
              本工具调 adb 拉 Android 设备的目录（如 /sdcard/DCIM 整个相册）。 adb 是 Android
              官方调试桥，所有 Android 工具都用它。
              {/* v2.8.53: Windows 上加一键 winget 安装按钮 */}
              {typeof navigator !== 'undefined' &&
                navigator.platform?.toLowerCase().includes('win') && (
                  <>
                    {'\n\n'}
                    <b>✨ 一键安装（推荐）：</b>
                    {'\n'}
                    <button
                      type="button"
                      className="btn btn--sm btn--primary"
                      style={{ marginTop: 6 }}
                      disabled={phase === 'starting'}
                      onClick={async () => {
                        setErr('')
                        setPhase('starting')
                        try {
                          // @ts-ignore wails-generated
                          await wailsApp?.InstallADBViaWinget?.()
                          // 安装成功 → 重检测
                          const status = await wailsApp?.MTPCheck?.()
                          if (status?.available) {
                            setAdbMissing(false)
                            const list = await wailsApp?.MTPListDevices?.()
                            setDevs(list || [])
                            if (list?.[0]) setSerial(list[0].serial)
                          } else {
                            setErr(
                              'winget 报告装成功，但 adb 检测仍失败。可能需重启本工具让新 PATH 生效。',
                            )
                          }
                        } catch (e: any) {
                          setErr('winget 安装失败：' + getErrorMessage(e))
                        } finally {
                          setPhase('input')
                        }
                      }}
                    >
                      {phase === 'starting'
                        ? '正在用 winget 安装...'
                        : '🚀 用 winget 装 adb (Win10 1809+)'}
                    </button>
                    {'\n\n'}
                  </>
                )}
              {'\n'}
              <b>手动安装：</b>
              {'\n'}1. 访问 Google 官方下载页：{' '}
              <a
                href="https://developer.android.com/tools/releases/platform-tools"
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--accent)' }}
              >
                https://developer.android.com/tools/releases/platform-tools
              </a>
              {'\n'}2. 下载 platform-tools-latest-
              <b>
                {typeof navigator !== 'undefined' &&
                navigator.platform?.toLowerCase().includes('win')
                  ? 'windows'
                  : typeof navigator !== 'undefined' &&
                      navigator.platform?.toLowerCase().includes('mac')
                    ? 'darwin'
                    : 'linux'}
              </b>
              .zip，解压到任意位置
              {'\n'}3. 把解压后的目录加进系统 <code className="mono">PATH</code> 环境变量
              {'\n'}4. 重启本工具，再打开本对话框
            </div>
          </div>
        </div>
      )}
      {phase !== 'loading' && !adbMissing && (
        <>
          {devs.length === 0 ? (
            <div className="banner banner--info" style={{ margin: '0 0 12px 0' }}>
              <div className="banner__content">
                <div className="banner__title">未发现 Android 设备</div>
                <div className="banner__text">
                  手机开 USB 调试 → 接 USB → 点手机弹出的"允许 USB 调试"
                </div>
              </div>
            </div>
          ) : (
            <>
              <Field label="选 Android 设备">
                <select
                  value={serial}
                  onChange={(e: any) => setSerial(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '6px 10px',
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    background: 'var(--bg-surface)',
                    color: 'var(--text)',
                    fontSize: 13,
                  }}
                >
                  {devs.map((d) => (
                    <option key={d.serial} value={d.serial}>
                      {d.model || d.serial} ({d.state}) {d.product || ''}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="手机端目录" hint="不要选 /sdcard/ 根（含 100GB+ 媒体文件，全拉慢）">
                <TextInput value={src} onChange={setSrc} placeholder="/sdcard/DCIM" />
                <div style={{ marginTop: 6, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {COMMON_PATHS.map((p: any) => (
                    <button
                      key={p}
                      className="btn btn--sm btn--ghost"
                      style={{ fontSize: 10, padding: '2px 8px' }}
                      onClick={() => setSrc(p)}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="本地目标目录">
                <div style={{ display: 'flex', gap: 6 }}>
                  <div style={{ flex: 1 }}>
                    <TextInput value={dst} onChange={setDst} placeholder="点右侧浏览选目录" />
                  </div>
                  {/* v2.8.53: 加资源管理器选目录按钮，比手敲路径强 */}
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={async () => {
                      try {
                        const picked = await wailsApp?.SelectDirectory?.('选 ADB pull 输出目录')
                        if (picked) setDst(picked)
                      } catch (e) {
                        setErr('选目录失败: ' + getErrorMessage(e))
                      }
                    }}
                  >
                    浏览…
                  </button>
                </div>
              </Field>
            </>
          )}
        </>
      )}
      {err && (
        <div className="banner banner--danger" style={{ margin: '12px 0 0 0' }}>
          <div className="banner__content">
            <div className="banner__title">失败</div>
            <div className="banner__text" style={{ whiteSpace: 'pre-line' }}>
              {err}
            </div>
          </div>
        </div>
      )}
    </GenericModal>
  )
}

// =============================================================================
// 7. DiskDumpModal —— 整盘镜像 dump (.img)
// =============================================================================
