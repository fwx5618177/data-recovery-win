import React, { useEffect, useState } from 'react'
import { toast } from '../../toast'
import { Field, GenericModal, ModalProps, TextInput, getErrorMessage } from './ModalPrimitives'

export function IOSBackupModal({ wailsApp, outputDir, onClose, onStarted }: ModalProps) {
  const [phase, setPhase] = useState('checking') // checking → input → pairing → backup → done
  const [tools, setTools] = useState<any>(null)
  const [devices, setDevices] = useState<any[]>([])
  const [selUDID, setSelUDID] = useState('')
  const [outDir, setOutDir] = useState(outputDir || '')
  const [pwd, setPwd] = useState('')
  const [err, setErr] = useState('')
  const [progressMsg, setProgressMsg] = useState('')

  // 工具检测 + 设备列表
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const status = await wailsApp?.IOSDirectCheck?.()
        if (cancelled) return
        setTools(status)
        if (!status?.available) {
          setErr(
            'libimobiledevice 未安装\nmacOS: brew install libimobiledevice\nLinux: apt install libimobiledevice-utils',
          )
          setPhase('input')
          return
        }
        const devs = await wailsApp?.IOSListDevices?.()
        if (cancelled) return
        setDevices(devs || [])
        if (devs?.[0]) setSelUDID(devs[0].udid)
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

  // backup 进度事件
  useEffect(() => {
    if (phase !== 'backup') return
    if (!(globalThis as any).runtime?.EventsOn) return
    const un = (globalThis as any).runtime.EventsOn('ios:backupCompleted', () => {
      setPhase('done')
    })
    const unErr = (globalThis as any).runtime.EventsOn('ios:backupError', (e: any) => {
      setErr(String(getErrorMessage(e)))
      setPhase('input')
    })
    // libimobiledevice 不发细粒度进度；显示心跳
    const tickId = setInterval(() => {
      setProgressMsg('正在传输备份…（典型 30GB 数据 ~30 分钟）')
    }, 5000)
    return () => {
      un?.()
      unErr?.()
      clearInterval(tickId)
    }
  }, [phase])

  const selDev = devices.find((d) => d.udid === selUDID)

  async function pair() {
    setErr('')
    setPhase('pairing')
    try {
      await wailsApp?.IOSPair?.(selUDID)
      // pair 成功后刷新设备状态
      const devs = await wailsApp?.IOSListDevices?.()
      setDevices(devs || [])
      setPhase('input')
    } catch (e) {
      setErr(String(getErrorMessage(e)) + "\n（请在 iPhone 屏幕上点 'Trust this Computer'）")
      setPhase('input')
    }
  }

  async function startBackup() {
    setErr('')
    setProgressMsg('')
    setPhase('backup')
    try {
      await wailsApp?.IOSTriggerBackupAndScan?.(selUDID, outDir, pwd)
      onStarted?.()
    } catch (e) {
      setErr(String(getErrorMessage(e)))
      setPhase('input')
    }
  }

  return (
    <GenericModal
      title="🍎 iOS 直连备份触发"
      onClose={onClose}
      width={580}
      footer={
        <>
          <button className="btn btn--sm" onClick={onClose}>
            {phase === 'backup' ? '后台继续' : '关闭'}
          </button>
          {phase === 'input' && tools?.available && selDev && !selDev.trusted && (
            <button className="btn btn--sm btn--primary" onClick={pair}>
              📱 配对设备
            </button>
          )}
          {phase === 'input' && tools?.available && selDev?.trusted && (
            <button className="btn btn--sm btn--primary" onClick={startBackup} disabled={!outDir}>
              触发系统级备份
            </button>
          )}
        </>
      }
    >
      {phase === 'checking' && <div className="muted">检测 libimobiledevice 工具链…</div>}

      {phase !== 'checking' && tools && !tools.available && (
        <div className="banner banner--danger" style={{ margin: 0 }}>
          <div className="banner__content">
            <div className="banner__title">libimobiledevice 未安装</div>
            <div className="banner__text" style={{ whiteSpace: 'pre-line' }}>
              {/* v2.8.29: 用 prominent 安装指令 + 复制 + 下载链接代替简单文字 */}
              libimobiledevice 是 Apple 设备直连备份的官方开源工具链。本工具用它触发 iOS 系统级
              iTunes 备份并立刻扫描，不需要在 PC 上装 iTunes。
              {'\n\n'}
              <b>安装：</b>
              {'\n'}
              <b>macOS</b>: <code className="mono">brew install libimobiledevice</code>
              {'\n'}
              <b>Linux (Debian/Ubuntu)</b>:{' '}
              <code className="mono">sudo apt install libimobiledevice-utils</code>
              {'\n'}
              <b>Windows</b>: 装{' '}
              <a
                href="https://github.com/libimobiledevice-win32/imobiledevice-net/releases"
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--accent)' }}
              >
                libimobiledevice-net 预编译版
              </a>
              （解压后把目录加进 PATH）
              {'\n\n'}
              <span style={{ color: 'var(--text-muted)' }}>装好后重启本工具，再打开本对话框。</span>
            </div>
          </div>
        </div>
      )}

      {phase === 'input' && tools?.available && (
        <>
          {devices.length === 0 ? (
            <div className="banner banner--info" style={{ margin: '0 0 12px 0' }}>
              <div className="banner__content">
                <div className="banner__title">未发现 iOS 设备</div>
                <div className="banner__text">
                  用 USB 接 iPhone 并解锁屏幕，然后重新打开此对话框
                </div>
              </div>
            </div>
          ) : (
            <>
              <Field label="选 iPhone">
                <select
                  value={selUDID}
                  onChange={(e: any) => setSelUDID(e.target.value)}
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
                  {devices.map((d) => (
                    <option key={d.udid} value={d.udid}>
                      {d.name || '未命名'} ({d.model || '?'}, iOS {d.iosVer || '?'}){' '}
                      {d.trusted ? '✓ 已配对' : '⚠ 未配对'}
                    </option>
                  ))}
                </select>
              </Field>
              {selDev && !selDev.trusted && (
                <div className="banner banner--warning" style={{ margin: '0 0 12px 0' }}>
                  <div className="banner__content">
                    <div className="banner__title">设备未配对</div>
                    <div className="banner__text">
                      点下方"配对设备"按钮 → iPhone 屏幕会弹"信任此电脑" → 在手机上点信任。
                    </div>
                  </div>
                </div>
              )}
              {selDev?.trusted && (
                <>
                  <Field label="备份输出目录" hint="iOS 完整备份可能 30GB+，确保有足够空间">
                    <TextInput value={outDir} onChange={setOutDir} placeholder="/path/to/backup" />
                  </Field>
                  <Field
                    label="备份加密密码"
                    hint="如果 iPhone 启用了备份加密（设置→通用→iTunes），输入密码；否则留空"
                  >
                    <TextInput
                      value={pwd}
                      onChange={setPwd}
                      type="password"
                      placeholder="（无加密留空）"
                    />
                  </Field>
                </>
              )}
            </>
          )}
        </>
      )}

      {phase === 'pairing' && (
        <div>
          <div className="muted">触发 idevicepair pair…</div>
          <div
            style={{ marginTop: 8, padding: 12, background: 'var(--accent-soft)', borderRadius: 6 }}
          >
            👀 现在看 iPhone 屏幕，点 <b>"Trust this Computer"</b>，输入设备解锁码
          </div>
        </div>
      )}

      {phase === 'backup' && (
        <>
          <div className="muted" style={{ marginBottom: 8 }}>
            备份运行中（idevicebackup2）…
          </div>
          <div className="progress" style={{ position: 'relative', height: 16 }}>
            <div
              className="progress__fill"
              style={{ width: '100%', animation: 'progressPulse 2s ease-in-out infinite' }}
            />
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 11,
                fontWeight: 600,
                color: 'white',
              }}
            >
              {progressMsg || '等待 iOS 响应…'}
            </div>
          </div>
        </>
      )}

      {phase === 'done' && (
        <div className="banner banner--success" style={{ margin: 0 }}>
          <div className="banner__content">
            <div className="banner__title">✅ 备份完成</div>
            <div className="banner__text">已自动启动 iOS 备份扫描；详见主面板进度</div>
          </div>
        </div>
      )}

      {err && phase !== 'checking' && (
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
// 5. PTPCameraModal —— gphoto2 数码相机/老 Android 拉照片
// =============================================================================

export function PTPCameraModal({ wailsApp, outputDir, onClose, onStarted }: ModalProps) {
  const [phase, setPhase] = useState('checking') // checking → input → starting
  const [tools, setTools] = useState<any>(null)
  const [devs, setDevs] = useState<any[]>([])
  const [port, setPort] = useState('')
  const [outDir, setOutDir] = useState(outputDir || '')
  const [err, setErr] = useState('')

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const status = await wailsApp?.PTPCheck?.()
        if (cancelled) return
        setTools(status)
        if (!status?.available) {
          setPhase('input')
          return
        }
        const list = await wailsApp?.PTPListDevices?.()
        if (cancelled) return
        setDevs(list || [])
        if (list?.[0]) setPort(list[0].port)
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
      await wailsApp?.PTPPullAllAndScan?.(port, outDir, 'full')
      onStarted?.()
      onClose()
    } catch (e) {
      setErr(String(getErrorMessage(e)))
      setPhase('input')
    }
  }

  return (
    <GenericModal
      title="📷 PTP 数码相机拉照片"
      onClose={onClose}
      width={560}
      footer={
        <>
          <button className="btn btn--sm" onClick={onClose}>
            取消
          </button>
          {tools?.available && (
            <button
              className="btn btn--sm btn--primary"
              onClick={start}
              disabled={!port || !outDir || phase === 'starting'}
            >
              {phase === 'starting' ? '启动中…' : '开始拉取并扫描'}
            </button>
          )}
        </>
      }
    >
      {phase === 'checking' && <div className="muted">检测 gphoto2…</div>}

      {phase !== 'checking' && tools && !tools.available && (
        <div className="banner banner--danger" style={{ margin: 0 }}>
          <div className="banner__content">
            <div className="banner__title">gphoto2 未安装</div>
            <div className="banner__text" style={{ whiteSpace: 'pre-line' }}>
              {/* v2.8.29: 加官方下载链接 */}
              gphoto2 是开源的相机 PTP 协议工具，用来通过 USB 拉取所有照片（包括相机里已删除但
              未覆盖的图片）。本工具调它批量 pull → 然后跑深度扫描雕刻找回更多。
              {'\n\n'}
              <b>安装：</b>
              {'\n'}
              <b>macOS</b>: <code className="mono">brew install gphoto2</code>
              {'\n'}
              <b>Linux (Debian/Ubuntu)</b>: <code className="mono">sudo apt install gphoto2</code>
              {'\n'}
              <b>Windows</b>: 装{' '}
              <a
                href="http://www.gphoto.org/proj/libgphoto2/"
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--accent)' }}
              >
                libgphoto2 官网
              </a>{' '}
              的预编译版 + 用{' '}
              <a
                href="https://zadig.akeo.ie/"
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--accent)' }}
              >
                Zadig
              </a>{' '}
              给相机替换 USB 驱动为 WinUSB
              {'\n\n'}
              <span style={{ color: 'var(--text-muted)' }}>装好后重启本工具，再打开本对话框。</span>
            </div>
          </div>
        </div>
      )}

      {phase !== 'checking' && tools?.available && (
        <>
          {tools.version && (
            <div className="muted" style={{ fontSize: 11, marginBottom: 8 }}>
              {tools.version}
            </div>
          )}
          {devs.length === 0 ? (
            <div className="banner banner--info" style={{ margin: '0 0 12px 0' }}>
              <div className="banner__content">
                <div className="banner__title">未发现 PTP 相机</div>
                <div className="banner__text">用 USB 接相机并开机，然后重新打开此对话框</div>
              </div>
            </div>
          ) : (
            <>
              <Field label="选相机">
                <select
                  value={port}
                  onChange={(e: any) => setPort(e.target.value)}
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
                    <option key={d.port} value={d.port}>
                      {d.model} → {d.port}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="拉到本地目录"
                hint="拉所有照片（含 raw / video）到这个目录，然后启动扫描"
              >
                <TextInput value={outDir} onChange={setOutDir} placeholder="/path/to/photos" />
              </Field>
            </>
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
// 6. ADBPullModal —— Android adb pull 目录到本地后扫描
// =============================================================================
