import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Shield } from 'lucide-react'
import Workbench from './components/Workbench'
import RecoveryPage from './components/RecoveryPage'
import ToastViewport from './components/ToastViewport'
import OCRSearchModal from './components/OCRSearchModal'
import MultiDiskScanModal from './components/MultiDiskScanModal'
import { DuplicateImagesModal } from './components/DuplicateImagesModal'
import { ToolDialog } from './components/ToolDialog'
import {
  CloudBackupsModal,
  NASScanModal,
  AndroidDumpModal,
  IOSBackupModal,
  PTPCameraModal,
  ADBPullModal,
  DiskDumpModal,
  TasksSidebar,
} from './components/MobileToolsModals'
import { CloseConfirmModal, UpdateBanner, pickAssetForPlatform } from './components/AppChrome'
import { TopBar } from './components/shell/TopBar'
import { Sidebar, type AppPage } from './components/shell/Sidebar'
import { AppFooter } from './components/shell/AppFooter'
import { CommandPalette } from './components/shell/CommandPalette'
import { SmartModal } from './components/modals/SmartModal'
import { AboutModal } from './components/modals/AboutModal'
import { OnboardingOverlay } from './components/modals/OnboardingOverlay'
import { EncryptedVolumeModal, type CryptoKind } from './components/modals/EncryptedVolumeModal'
import { RAIDAssembleModal } from './components/modals/RAIDAssembleModal'
import { HomePage } from './pages/HomePage'
import { CategoryPage } from './pages/CategoryPage'
import { ToolPage } from './pages/ToolPage'
import {
  DEFAULT_SCAN_MODE,
  getDriveLabel,
  isCancellationError,
  mergeFileIntoIndex,
  normalizeRecoveryCompletion,
} from './recovery-helpers'
import { getLocale, setLocale as applyLocale, onLocaleChange as subscribeLocale } from './i18n'
import {
  getTheme,
  getResolvedTheme,
  setTheme as applyTheme,
  onThemeChange as subscribeTheme,
  type Theme,
  type ResolvedTheme,
} from './theme'
import {
  type CategoryId,
  type DiskToolMode,
  type Locale,
  type ModalId,
  type ScanMode,
  type ToolDef,
} from './catalog'
import type { BackendDrive } from './drive-adapters'
import {
  executeDirectAction,
  openExportDiagnosticsDialog,
  runApfsSnapshots,
  runGptRecover,
  runSedCheck,
  type ToolDialogConfig,
} from './tool-actions'
import { toast } from './toast'
import './style.css'
import './shell.css'

const ONBOARDING_KEY = 'drm.onboardingDone'

const INITIAL_SCAN_PROGRESS = {
  phase: 'ready',
  percent: 0,
  bytesScanned: 0,
  totalBytes: 0,
  filesFound: 0,
  currentFile: '',
  speed: 0,
  eta: '--',
  elapsed: '--',
}

const INITIAL_RECOVERY_PROGRESS = {
  current: 0,
  total: 0,
  currentFile: '',
  bytesWritten: 0,
  success: 0,
  partial: 0,
  failed: 0,
}

function getErrorText(error: unknown): string {
  if (error instanceof Error) return error.message.trim()
  return String((error as any)?.message || error || '').trim()
}

function getFriendlyActionError(action: string, error: unknown): string {
  const text = getErrorText(error)
  if (!text) return `${action}失败，请重试一次。`
  if (/管理员|权限|uac|access denied|sudo|permission/i.test(text)) {
    return `${action}失败。\n请允许管理员 / root 权限后再试。`
  }
  if (/同一块物理磁盘|同一块磁盘|源盘所在/i.test(text)) {
    return `${action}失败。\n恢复目录和源盘在同一块磁盘上，继续写入会覆盖待恢复数据。\n请改选另一块磁盘或 U 盘。`
  }
  if (/未选择任何文件|未找到要恢复的文件/i.test(text)) {
    return `${action}失败。\n请先选择要恢复的文件。`
  }
  if (/恢复引擎|bridge|wails/i.test(text)) {
    return `${action}失败。\n当前没有连接到本地恢复引擎，请从桌面版程序启动。`
  }
  return `${action}失败。\n${text}`
}

function readInitialOnboarding(): boolean {
  try {
    return globalThis.localStorage?.getItem(ONBOARDING_KEY) !== '1'
  } catch {
    return false
  }
}

export default function App() {
  // ------------------------- theme & locale -------------------------
  const [theme, setThemeState] = useState<Theme>(() => getTheme())
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() => getResolvedTheme())
  const [locale, setLocaleState] = useState<Locale>(() => (getLocale() === 'en' ? 'en' : 'zh'))

  useEffect(() => {
    const offTheme = subscribeTheme((t, resolved) => {
      setThemeState(t)
      setResolvedTheme(resolved)
    })
    const offLoc = subscribeLocale((loc) => {
      setLocaleState(loc === 'en' ? 'en' : 'zh')
    })
    return () => {
      offTheme()
      offLoc()
    }
  }, [])

  // ------------------------- bridge / runtime -------------------------
  const [bridgeState, setBridgeState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [bridgeError, setBridgeError] = useState('')
  const [wailsApp, setWailsApp] = useState<any>(null)
  const [wailsRuntime, setWailsRuntime] = useState<any>(null)

  // ------------------------- system metadata -------------------------
  const [isAdmin, setIsAdmin] = useState(false)
  const [platform, setPlatform] = useState('')
  const [isRequestingElevation, setIsRequestingElevation] = useState(false)
  const [appVersion, setAppVersion] = useState('dev')

  // ------------------------- shell navigation -------------------------
  const [page, setPage] = useState<AppPage>('home')
  const [selectedCategoryId, setSelectedCategoryId] = useState<CategoryId | null>(null)
  const [selectedToolId, setSelectedToolId] = useState<string | null>(null)
  const [showAboutModal, setShowAboutModal] = useState(false)
  const [showOnboarding, setShowOnboarding] = useState<boolean>(readInitialOnboarding)
  const [showCommandPalette, setShowCommandPalette] = useState(false)
  const [smartModalDrive, setSmartModalDrive] = useState<BackendDrive | null>(null)

  const dismissOnboarding = useCallback(() => {
    setShowOnboarding(false)
    try {
      globalThis.localStorage?.setItem(ONBOARDING_KEY, '1')
    } catch {
      /* no-op */
    }
  }, [])

  // ------------------------- drives & session -------------------------
  const [drives, setDrives] = useState<BackendDrive[]>([])
  const [isLoadingDrives, setIsLoadingDrives] = useState(false)
  const [driveLoadError, setDriveLoadError] = useState('')
  const [selectedDrive, setSelectedDrive] = useState<BackendDrive | null>(null)
  const [pendingSession, setPendingSession] = useState<any>(null)
  const [shadows, setShadows] = useState<any[]>([])
  const [encryptedVolumes, setEncryptedVolumes] = useState<any[]>([])

  // ------------------------- modals & dialogs -------------------------
  const [showCloseConfirm, setShowCloseConfirm] = useState(false)
  const [duplicateGroups, setDuplicateGroups] = useState<string[][] | null>(null)
  const [toolDialog, setToolDialog] = useState<ToolDialogConfig | null>(null)
  const [openMobileModal, setOpenMobileModal] = useState<ModalId | null>(null)
  const [encryptedModalInit, setEncryptedModalInit] = useState<{
    kind: CryptoKind
    drivePath?: string
    offsetHex?: string
  } | null>(null)

  // ------------------------- scan state -------------------------
  const [scanActive, setScanActive] = useState(false)
  const [scanProgress, setScanProgress] = useState(INITIAL_SCAN_PROGRESS)
  const [bitlockerState, setBitlockerState] = useState<any>(null)
  const [files, setFiles] = useState<any[]>([])
  const fileIndexRef = useRef(new Map<string, any>())
  const pendingFilesRef = useRef<any[]>([])
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ------------------------- recovery state -------------------------
  const [outputDir, setOutputDir] = useState('')
  const [outputValidation, setOutputValidation] = useState('')
  const [outputFreeSpace, setOutputFreeSpace] = useState<any>(null)
  const [recoveryActive, setRecoveryActive] = useState(false)
  const [recoveryProgress, setRecoveryProgress] = useState(INITIAL_RECOVERY_PROGRESS)
  const [recoveryRecords, setRecoveryRecords] = useState<any[]>([])

  // ------------------------- update state -------------------------
  const [updateInfo, setUpdateInfo] = useState<any>(null)
  const [updateDismissed, setUpdateDismissed] = useState(false)
  const [downloadState, setDownloadState] = useState<'idle' | 'downloading' | 'done' | 'error'>(
    'idle',
  )
  const [downloadProgress, setDownloadProgress] = useState<any>(null)
  const [pendingUpdate, setPendingUpdate] = useState<any>(null)

  // ------------------------- background tasks -------------------------
  const [mobileTasks, setMobileTasks] = useState(() => new Map<string, any>())
  const [taskHistory, setTaskHistory] = useState<any[]>([])
  const [tasksSidebarCollapsed, setTasksSidebarCollapsed] = useState(true)

  const upsertTask = useCallback((kind: string, patch: any) => {
    setTasksSidebarCollapsed(false)
    setMobileTasks((prev) => {
      const next = new Map(prev)
      const existing = next.get(kind) || { kind, startedAt: Date.now() }
      next.set(kind, { ...existing, ...patch })
      return next
    })
  }, [])

  const completeTask = useCallback((kind: string) => {
    setMobileTasks((prev) => {
      const task = prev.get(kind)
      if (!task) return prev
      setTaskHistory((hist) => [
        { ...task, id: `${kind}-${Date.now()}`, completedAt: Date.now() },
        ...hist,
      ])
      return prev
    })
    setTimeout(() => {
      setMobileTasks((prev) => {
        const next = new Map(prev)
        next.delete(kind)
        return next
      })
    }, 5000)
  }, [])

  const dismissTask = useCallback((kind: string) => {
    setMobileTasks((prev) => {
      const next = new Map(prev)
      next.delete(kind)
      return next
    })
  }, [])

  const dismissHistoryTask = useCallback((id: string) => {
    setTaskHistory((hist) => hist.filter((task) => task.id !== id))
  }, [])

  useEffect(() => {
    const id = setInterval(() => {
      const cutoff = Date.now() - 5 * 60 * 1000
      setTaskHistory((hist) => hist.filter((task) => (task.completedAt || 0) > cutoff))
    }, 30000)
    return () => clearInterval(id)
  }, [])

  const cancelTask = useCallback(
    async (kind: string) => {
      const ipcMap: Record<string, string> = {
        'android-dump': 'CancelAndroidDump',
        'adb-pull': 'CancelMTPPull',
        'ios-backup': 'CancelIOSBackup',
        'ptp-pull': 'CancelPTPPull',
        'disk-dump': 'CancelDiskDump',
      }
      const method = ipcMap[kind]
      if (!method || !wailsApp?.[method]) return
      try {
        await wailsApp[method]()
      } catch (e: any) {
        upsertTask(kind, { error: '取消失败: ' + (e?.message || e), done: true })
        completeTask(kind)
      }
    },
    [wailsApp, upsertTask, completeTask],
  )

  // ------------------------- 1. Load Wails bridge -------------------------
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        // @ts-ignore wails-generated module, exists at runtime / after wails generate module
        const appMod = await import('../wailsjs/go/appcore/App')
        // @ts-ignore wails-generated module, exists at runtime / after wails generate module
        const rtMod = await import('../wailsjs/runtime/runtime')
        if (cancelled) return
        setWailsApp(appMod)
        setWailsRuntime(rtMod)
        setBridgeError('')
        setBridgeState('ready')
      } catch (err: any) {
        if (cancelled) return
        setBridgeState('error')
        setBridgeError(
          `无法连接本地恢复引擎，请从桌面版程序启动。\n\n技术信息：${getErrorText(err) || '未知错误'}`,
        )
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // ------------------------- 2. Load drives & metadata -------------------------
  const loadDrives = useCallback(async () => {
    if (bridgeState !== 'ready' || !wailsApp?.GetDrives) {
      setDrives([])
      return
    }
    setIsLoadingDrives(true)
    setDriveLoadError('')
    try {
      const list = await wailsApp.GetDrives()
      setDrives(Array.isArray(list) ? list : [])
    } catch (err: any) {
      setDrives([])
      setDriveLoadError(getFriendlyActionError('读取磁盘列表', err))
    } finally {
      setIsLoadingDrives(false)
    }
  }, [bridgeState, wailsApp])

  const loadEncryptedVolumesForDrive = useCallback(
    async (drivePath: string) => {
      if (!wailsApp?.ScanEncryptedVolumes || !drivePath) return
      try {
        const list = await wailsApp.ScanEncryptedVolumes(drivePath)
        if (Array.isArray(list)) {
          setEncryptedVolumes((prev) => {
            const others = prev.filter((v: any) => v.drivePath !== drivePath)
            return [...others, ...list]
          })
        }
      } catch {
        /* 静默降级 */
      }
    },
    [wailsApp],
  )

  useEffect(() => {
    if (bridgeState !== 'ready' || !wailsApp) return
    ;(async () => {
      try {
        setIsAdmin(Boolean(await wailsApp.IsAdmin?.()))
      } catch {
        /* noop */
      }
      try {
        setPlatform(String((await wailsApp.Platform?.()) || ''))
      } catch {
        /* noop */
      }
      try {
        const v = await wailsApp.GetAppVersion?.()
        if (v) setAppVersion(String(v))
      } catch {
        /* noop */
      }
      try {
        if (wailsApp.LoadLastSession) {
          const snap = await wailsApp.LoadLastSession()
          if (snap && Array.isArray(snap.files)) setPendingSession(snap)
        }
      } catch {
        /* noop */
      }
      try {
        if (wailsApp.ListShadowCopies) {
          const list = await wailsApp.ListShadowCopies()
          if (Array.isArray(list)) setShadows(list)
        }
      } catch {
        /* noop */
      }
      try {
        if (wailsApp.GetPendingUpdate) {
          const p = await wailsApp.GetPendingUpdate()
          if (p && p.version) {
            setPendingUpdate(p)
            setDownloadState('done')
          }
        }
      } catch {
        /* noop */
      }
    })()
    loadDrives()
  }, [bridgeState, wailsApp, loadDrives])

  useEffect(() => {
    if (!selectedDrive) return
    const match = drives.find((d) => d.path === selectedDrive.path)
    if (!match && !selectedDrive.path.startsWith('__') && page === 'tool') {
      // 仅在磁盘列表刷新且该物理盘消失时清空（镜像文件不清空）
      if (drives.length > 0 && !selectedDrive.name?.startsWith('镜像:')) {
        setSelectedDrive(null)
      }
    } else if (match && match !== selectedDrive) {
      setSelectedDrive(match)
    }
  }, [drives, selectedDrive, page])

  useEffect(() => {
    if (!selectedDrive?.path || selectedDrive.path.startsWith('__')) return
    loadEncryptedVolumesForDrive(selectedDrive.path)
  }, [selectedDrive, loadEncryptedVolumesForDrive])

  // 轻量 30s 刷新磁盘列表（空闲非扫描状态）
  useEffect(() => {
    if (bridgeState !== 'ready' || scanActive || recoveryActive) return
    if (page === 'workbench' || page === 'recovery') return
    const id = setInterval(() => {
      loadDrives()
    }, 30_000)
    return () => clearInterval(id)
  }, [bridgeState, scanActive, recoveryActive, page, loadDrives])

  // ------------------------- 3. Scan event buffering -------------------------
  const resetScanState = useCallback(() => {
    fileIndexRef.current = new Map<string, any>()
    pendingFilesRef.current = []
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current)
      flushTimerRef.current = null
    }
    setFiles([])
    setScanProgress(INITIAL_SCAN_PROGRESS)
  }, [])

  const flushPending = useCallback(() => {
    const pending = pendingFilesRef.current
    if (pending.length === 0) return
    pendingFilesRef.current = []
    flushTimerRef.current = null

    const idx = fileIndexRef.current
    pending.forEach((f: any) => {
      if (!f?.id) return
      mergeFileIntoIndex(idx, f)
    })
    startTransition(() => {
      setFiles(Array.from(idx.values()))
    })
  }, [])

  const queueFile = useCallback(
    (file: any) => {
      if (!file?.id) return
      pendingFilesRef.current.push(file)
      if (flushTimerRef.current) return
      const n = fileIndexRef.current.size
      let interval = 200
      if (n >= 50000) interval = 5000
      else if (n >= 10000) interval = 2000
      else if (n >= 2000) interval = 500
      flushTimerRef.current = setTimeout(flushPending, interval)
    },
    [flushPending],
  )

  useEffect(
    () => () => {
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current)
    },
    [],
  )

  // ------------------------- 4. Wails event subscriptions -------------------------
  useEffect(() => {
    if (bridgeState !== 'ready' || !wailsRuntime?.EventsOn) return

    const offProg = wailsRuntime.EventsOn('scan:progress', (p: any) => {
      setScanProgress((prev: any) => {
        const merged = { ...prev, ...p }
        if (typeof prev.percent === 'number' && typeof merged.percent === 'number') {
          if (merged.percent < prev.percent && merged.percent < 100) {
            merged.percent = prev.percent
          }
        }
        return merged
      })
    })

    const offSlowDrive = wailsRuntime.EventsOn('scan:slowDrive', (payload: any) => {
      if (!payload || typeof payload !== 'object') return
      toast.warning({
        title: '扫描盘速过慢（硬件层限制）',
        description: String(
          payload.hint || '盘速持续 < 200 KB/s，建议先整盘转存到内部 SSD .img 再扫描。',
        ),
        duration: 0,
        dedupeKey: 'scan-slow-drive',
      })
    })

    const offFound = wailsRuntime.EventsOn('scan:fileFound', (payload: any) => {
      if (Array.isArray(payload)) {
        for (const f of payload) queueFile(f)
      } else if (payload) {
        queueFile(payload)
      }
    })

    const offDone = wailsRuntime.EventsOn('scan:completed', (result: any) => {
      setScanActive(false)
      flushPending()
      if (Array.isArray(result?.files)) {
        const idx = new Map<string, any>()
        result.files.forEach((f: any) => {
          if (f?.id) idx.set(f.id, f)
        })
        fileIndexRef.current = idx
        startTransition(() => setFiles(Array.from(idx.values())))
      }
    })

    const offErr = wailsRuntime.EventsOn('scan:error', (payload: any) => {
      const msg = payload?.message || payload || '未知错误'
      setScanActive(false)
      flushPending()
      if (isCancellationError(msg)) return
      toast.error(getFriendlyActionError('扫描', msg))
    })

    const offRecProg = wailsRuntime.EventsOn('recovery:progress', (p: any) => {
      setRecoveryProgress((prev: any) =>
        normalizeRecoveryCompletion(p, prev.total, prev.bytesWritten),
      )
    })

    const offRecDone = wailsRuntime.EventsOn('recovery:completed', (p: any) => {
      const norm = normalizeRecoveryCompletion(p, 0, 0)
      setRecoveryProgress(norm)
      setRecoveryActive(false)
      if (norm.records && norm.records.length > 0) {
        setRecoveryRecords(norm.records)
      } else if (wailsApp?.GetLastRecoveryRecords) {
        wailsApp
          .GetLastRecoveryRecords()
          .then((list: any) => setRecoveryRecords(list || []))
          .catch(() => setRecoveryRecords([]))
      } else {
        setRecoveryRecords([])
      }
    })

    const offRecErr = wailsRuntime.EventsOn('recovery:error', (payload: any) => {
      const msg = payload?.message || payload || '未知错误'
      setRecoveryActive(false)
      toast.error(getFriendlyActionError('恢复', msg))
    })

    const offFileDrop = wailsRuntime.EventsOn('files:dropped', (paths: any) => {
      if (!Array.isArray(paths) || paths.length === 0) return
      const path = String(paths[0])
      const looksLikeImage = /\.(img|raw|dd|iso|dmg|vhd|vhdx|vmdk|001|e01)$/i.test(path)
      if (!looksLikeImage) {
        toast.warning({
          title: `不支持拖入 "${path.split(/[\\/]/).pop()}"`,
          description:
            '请拖入磁盘镜像文件 (.img / .raw / .dd / .iso / .dmg / .vhd / .vhdx / .vmdk / .001 / .e01)',
        })
        return
      }
      const fakeDrive: BackendDrive = { path, name: `镜像: ${path.split(/[\\/]/).pop()}` }
      setSelectedDrive(fakeDrive)
      resetScanState()
      setScanActive(true)
      setPage('workbench')
      wailsApp?.StartScan?.(path, DEFAULT_SCAN_MODE).catch((err: any) => {
        setScanActive(false)
        toast.error(getFriendlyActionError('启动镜像扫描', err))
        setPage('home')
      })
    })

    const offBLDerive = wailsRuntime.EventsOn('bitlocker:keyDeriving', (p: any) => {
      setBitlockerState((prev: any) => ({
        phase: 'deriving',
        done: Number(p?.done || 0),
        total: Number(p?.total || 1048576),
        volume: prev?.volume,
      }))
    })
    const offBLUnlocked = wailsRuntime.EventsOn('bitlocker:unlocked', (info: any) => {
      setBitlockerState((prev: any) => ({
        phase: 'unlocked',
        done: 1048576,
        total: 1048576,
        info,
        volume: prev?.volume,
      }))
    })

    const offCloseReq = wailsRuntime.EventsOn('app:closeRequested', () => {
      setShowCloseConfirm(true)
    })

    const offUpdate = wailsRuntime.EventsOn('update:available', (payload: any) => {
      if (payload?.hasUpdate) setUpdateInfo(payload)
    })
    const offDownloadProg = wailsRuntime.EventsOn('update:downloadProgress', (p: any) => {
      setDownloadProgress(p)
    })
    const offDownloaded = wailsRuntime.EventsOn('update:downloaded', (p: any) => {
      setDownloadState('done')
      setPendingUpdate(p)
    })
    const offDownloadErr = wailsRuntime.EventsOn('update:downloadError', (msg: any) => {
      setDownloadState('error')
      toast.error('下载更新失败：' + (msg?.message || msg || '未知错误'))
    })

    const offMobile = [
      wailsRuntime.EventsOn('mtp:dumpStarted', (p: any) => {
        upsertTask('android-dump', {
          label: `Android dump: ${p?.block || '?'}`,
          progress: 0,
          totalBytes: 0,
        })
      }),
      wailsRuntime.EventsOn('mtp:dumpProgress', (b: any) => {
        const bytes = typeof b === 'number' ? b : Number(b) || 0
        upsertTask('android-dump', {
          progress: bytes,
          label: `Android dump: ${(bytes / 1024 / 1024).toFixed(1)} MB`,
        })
      }),
      wailsRuntime.EventsOn('mtp:dumpCompleted', () => {
        upsertTask('android-dump', { label: 'Android dump 完成 ✓', done: true })
        completeTask('android-dump')
      }),
      wailsRuntime.EventsOn('mtp:dumpError', (e: any) => {
        upsertTask('android-dump', { label: 'Android dump 失败', error: String(e), done: true })
        completeTask('android-dump')
      }),
      wailsRuntime.EventsOn('mtp:pullStarted', (p: any) => {
        upsertTask('adb-pull', {
          label: `ADB pull: ${typeof p === 'object' ? p?.src || '' : p || ''}`,
          progress: -1,
        })
      }),
      wailsRuntime.EventsOn('mtp:pullCompleted', (dst: any) => {
        upsertTask('adb-pull', { label: `ADB pull 完成 → ${dst || ''}`, done: true })
        completeTask('adb-pull')
      }),
      wailsRuntime.EventsOn('mtp:pullError', (e: any) => {
        upsertTask('adb-pull', { label: 'ADB pull 失败', error: String(e), done: true })
        completeTask('adb-pull')
      }),
      wailsRuntime.EventsOn('ios:backupStarted', (udid: any) => {
        upsertTask('ios-backup', {
          label: `iOS 备份 (${String(udid).slice(0, 12)}…)`,
          progress: -1,
        })
      }),
      wailsRuntime.EventsOn('ios:backupCompleted', () => {
        upsertTask('ios-backup', { label: 'iOS 备份完成 ✓', done: true })
        completeTask('ios-backup')
      }),
      wailsRuntime.EventsOn('ios:backupError', (e: any) => {
        upsertTask('ios-backup', { label: 'iOS 备份失败', error: String(e), done: true })
        completeTask('ios-backup')
      }),
      wailsRuntime.EventsOn('ptp:pullStarted', (port: any) => {
        upsertTask('ptp-pull', {
          label: `PTP 相机 (${port || '?'})`,
          progress: -1,
        })
      }),
      wailsRuntime.EventsOn('ptp:pullCompleted', (dst: any) => {
        upsertTask('ptp-pull', { label: `PTP pull 完成 → ${dst || ''}`, done: true })
        completeTask('ptp-pull')
      }),
      wailsRuntime.EventsOn('ptp:pullError', (e: any) => {
        upsertTask('ptp-pull', { label: 'PTP pull 失败', error: String(e), done: true })
        completeTask('ptp-pull')
      }),
      wailsRuntime.EventsOn('image:dumpStarted', (p: any) => {
        upsertTask('disk-dump', {
          label: `镜像 dump: ${typeof p === 'object' ? p?.src || '' : p || ''}`,
          progress: 0,
        })
      }),
      wailsRuntime.EventsOn('image:dumpProgress', (b: any) => {
        const bytes = typeof b === 'number' ? b : Number(b) || 0
        upsertTask('disk-dump', {
          progress: bytes,
          label: `镜像 dump: ${(bytes / 1024 / 1024).toFixed(1)} MB`,
        })
      }),
      wailsRuntime.EventsOn('image:dumpCompleted', () => {
        upsertTask('disk-dump', { label: '镜像 dump 完成 ✓', done: true })
        completeTask('disk-dump')
      }),
      wailsRuntime.EventsOn('image:dumpError', (e: any) => {
        upsertTask('disk-dump', { label: '镜像 dump 失败', error: String(e), done: true })
        completeTask('disk-dump')
      }),
    ]

    return () => {
      ;[
        offProg,
        offSlowDrive,
        offFound,
        offDone,
        offErr,
        offRecProg,
        offRecDone,
        offRecErr,
        offFileDrop,
        offBLDerive,
        offBLUnlocked,
        offCloseReq,
        offUpdate,
        offDownloadProg,
        offDownloaded,
        offDownloadErr,
        ...offMobile,
      ]
        .filter((fn) => typeof fn === 'function')
        .forEach((fn) => fn())
    }
  }, [
    bridgeState,
    wailsRuntime,
    wailsApp,
    queueFile,
    flushPending,
    resetScanState,
    upsertTask,
    completeTask,
  ])

  // ------------------------- 5. Scan & Recovery actions -------------------------
  const startScan = useCallback(
    async (
      drive: BackendDrive,
      mode: ScanMode = DEFAULT_SCAN_MODE as ScanMode,
      includeDeletedPartitions = false,
    ) => {
      if (!drive || bridgeState !== 'ready' || !wailsApp?.StartScan) return
      try {
        const isSys = await wailsApp?.IsSystemDrive?.(drive.path)
        if (isSys) {
          const ok = globalThis.confirm?.(
            '这是系统盘\n\n' +
              '扫描系统盘会占用大量磁盘 IO，可能导致系统响应变慢。\n' +
              '更安全的做法是先制作 .img 镜像或将盘外接到另一台机器。\n\n' +
              '如果确认继续扫描系统盘，请点击「确定」。',
          )
          if (!ok) return
        }
      } catch {
        /* 检测失败不阻塞 */
      }

      setSelectedDrive(drive)
      resetScanState()
      setScanActive(true)
      setPage('workbench')
      try {
        if (wailsApp.StartScanWithOptions) {
          await wailsApp.StartScanWithOptions(drive.path, mode, includeDeletedPartitions)
        } else {
          await wailsApp.StartScan(drive.path, mode)
        }
      } catch (err: any) {
        setScanActive(false)
        toast.error(getFriendlyActionError('启动扫描', err))
        setPage('tool')
      }
    },
    [bridgeState, wailsApp, resetScanState],
  )

  const scanShadow = useCallback(
    async (shadow: any) => {
      if (!shadow?.devicePath || !wailsApp?.StartScan) return
      setSelectedDrive({
        path: shadow.devicePath,
        name: `VSS 快照 (${shadow.createdAt ? new Date(shadow.createdAt).toLocaleString() : '未知时间'})`,
      })
      resetScanState()
      setScanActive(true)
      setPage('workbench')
      try {
        await wailsApp.StartScan(shadow.devicePath, DEFAULT_SCAN_MODE)
      } catch (err: any) {
        setScanActive(false)
        toast.error(getFriendlyActionError('启动 VSS 扫描', err))
        setPage('tool')
      }
    },
    [wailsApp, resetScanState],
  )

  const scanImagePath = useCallback(
    async (path: string) => {
      if (!path || !wailsApp?.StartScan) return
      setSelectedDrive({ path, name: `镜像: ${path.split(/[\\/]/).pop()}` })
      resetScanState()
      setScanActive(true)
      setPage('workbench')
      try {
        await wailsApp.StartScan(path, DEFAULT_SCAN_MODE)
      } catch (err: any) {
        setScanActive(false)
        toast.error(getFriendlyActionError('启动镜像扫描', err))
        setPage('home')
      }
    },
    [wailsApp, resetScanState],
  )

  const selectImageFileAndScan = useCallback(async () => {
    if (!wailsApp?.SelectImageFile || !wailsApp?.StartScan) return
    let path = ''
    try {
      path = await wailsApp.SelectImageFile()
    } catch (err: any) {
      toast.error(getFriendlyActionError('选择镜像文件', err))
      return
    }
    if (!path) return
    await scanImagePath(path)
  }, [wailsApp, scanImagePath])

  const stopScan = useCallback(async () => {
    const stoppers = [
      wailsApp?.StopScan,
      wailsApp?.StopNASScan,
      wailsApp?.StopIOSBackupScan,
      wailsApp?.StopAndroidBackupScan,
    ]
    for (const fn of stoppers) {
      if (typeof fn === 'function') {
        try {
          await fn()
        } catch {
          /* noop */
        }
      }
    }
    setScanActive(false)
  }, [wailsApp])

  const safeBackToToolOrHome = useCallback(
    async (target: AppPage = 'tool') => {
      if (scanActive) {
        await stopScan()
      } else if (wailsApp?.StopScan) {
        try {
          await wailsApp.StopScan()
        } catch {
          /* noop */
        }
      }
      if (target === 'tool' && !selectedCategoryId) {
        setSelectedCategoryId('local')
        setSelectedToolId('local-full-scan')
      }
      setPage(target)
    },
    [scanActive, stopScan, wailsApp, selectedCategoryId],
  )

  // Global keyboard shortcuts (Cmd/Ctrl+K, Esc, Cmd/Ctrl+F, Cmd/Ctrl+A)
  useEffect(() => {
    function handler(e: KeyboardEvent) {
      const isMod = e.metaKey || e.ctrlKey
      if (isMod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setShowCommandPalette((v) => !v)
        return
      }

      const inEditable =
        e.target instanceof HTMLElement &&
        (e.target.tagName === 'INPUT' ||
          e.target.tagName === 'TEXTAREA' ||
          e.target.isContentEditable)

      if (e.key === 'Escape' && !inEditable && scanActive && !showCommandPalette) {
        e.preventDefault()
        if (globalThis.confirm?.('停止当前扫描？')) {
          stopScan()
        }
        return
      }

      if (isMod && e.key.toLowerCase() === 'f' && page === 'workbench') {
        const input = globalThis.document?.querySelector(
          '.file-table-search input',
        ) as HTMLInputElement | null
        if (input) {
          e.preventDefault()
          input.focus()
          input.select?.()
        }
        return
      }

      if (isMod && e.key.toLowerCase() === 'a' && page === 'workbench' && !inEditable) {
        const allBtn = globalThis.document?.querySelector(
          "[data-shortcut='select-all-visible']",
        ) as HTMLButtonElement | null
        if (allBtn) {
          e.preventDefault()
          allBtn.click()
        }
      }
    }
    globalThis.addEventListener('keydown', handler)
    return () => globalThis.removeEventListener('keydown', handler)
  }, [scanActive, page, stopScan, showCommandPalette])

  const unlockBitLockerMemoryAndScan = useCallback(
    async (vol: any, memImagePath: string) => {
      if (!vol || !memImagePath || !wailsApp?.UnlockBitLockerWithMemoryImage) return
      setSelectedDrive({
        path: vol.drivePath,
        name: `BitLocker (TPM via ${memImagePath.split(/[\\/]/).pop()})`,
      })
      setBitlockerState({ phase: 'deriving', done: 0, total: 1, volume: vol })
      resetScanState()
      setScanActive(true)
      setPage('workbench')
      try {
        await wailsApp.UnlockBitLockerWithMemoryImage(
          vol.drivePath,
          Number(vol.offset || 0).toString(16),
          memImagePath,
          DEFAULT_SCAN_MODE,
        )
      } catch (err: any) {
        setScanActive(false)
        setBitlockerState({ phase: 'error', error: getErrorText(err) || '解锁失败', volume: vol })
        toast.error(getFriendlyActionError('BitLocker 内存解锁', err))
        setPage('tool')
      }
    },
    [wailsApp, resetScanState],
  )

  const unlockBitLockerAndScan = useCallback(
    async (vol: any, recoveryKey: string) => {
      if (!vol || !recoveryKey || !wailsApp?.UnlockBitLockerAndScan) return
      setSelectedDrive({
        path: vol.drivePath,
        name: `BitLocker · ${vol.drivePath} @ 0x${Number(vol.offset || 0).toString(16)}`,
      })
      setBitlockerState({
        phase: 'deriving',
        done: 0,
        total: 1048576,
        volume: vol,
      })
      resetScanState()
      setScanActive(true)
      setPage('workbench')
      try {
        await wailsApp.UnlockBitLockerAndScan(
          vol.drivePath,
          Number(vol.offset || 0).toString(16),
          recoveryKey,
          DEFAULT_SCAN_MODE,
        )
      } catch (err: any) {
        setScanActive(false)
        setBitlockerState({
          phase: 'error',
          error: getErrorText(err) || '解锁失败',
          volume: vol,
        })
        toast.error(getFriendlyActionError('BitLocker 解锁 / 扫描', err))
        setPage('tool')
      }
    },
    [wailsApp, resetScanState],
  )

  const selectOutputDir = useCallback(async () => {
    if (!wailsApp?.SelectOutputDir) return ''
    try {
      const dir = await wailsApp.SelectOutputDir()
      if (!dir) return ''
      setOutputDir(dir)
      try {
        const errText = wailsApp.ValidateOutputDir ? await wailsApp.ValidateOutputDir(dir) : ''
        setOutputValidation(errText || '')
      } catch (err: any) {
        setOutputValidation(getErrorText(err))
      }
      try {
        if (wailsApp.GetFreeSpace) {
          setOutputFreeSpace(await wailsApp.GetFreeSpace(dir))
        }
      } catch {
        setOutputFreeSpace(null)
      }
      return dir
    } catch (err: any) {
      toast.error(getFriendlyActionError('选择恢复目录', err))
      return ''
    }
  }, [wailsApp])

  const startRecovery = useCallback(
    async (
      fileIDs: string[],
      opts: { allowSameDisk?: boolean; archiveByExifDate?: boolean } = {},
    ) => {
      if (!Array.isArray(fileIDs) || fileIDs.length === 0 || !outputDir) return
      if (!wailsApp?.StartRecovery) return
      const allowSameDisk = Boolean(opts.allowSameDisk)
      const archiveByExifDate = Boolean(opts.archiveByExifDate)
      try {
        if (wailsApp.StartRecoveryWithOptions) {
          await wailsApp.StartRecoveryWithOptions(
            fileIDs,
            outputDir,
            allowSameDisk,
            archiveByExifDate,
          )
        } else if (allowSameDisk && wailsApp.StartRecoveryEx) {
          await wailsApp.StartRecoveryEx(fileIDs, outputDir, true)
        } else {
          await wailsApp.StartRecovery(fileIDs, outputDir)
        }
      } catch (err: any) {
        toast.error(getFriendlyActionError('启动恢复', err))
        return
      }
      setRecoveryActive(true)
      setRecoveryProgress({ ...INITIAL_RECOVERY_PROGRESS, total: fileIDs.length })
      setRecoveryRecords([])
      setPage('recovery')
    },
    [outputDir, wailsApp],
  )

  const stopRecovery = useCallback(() => {
    wailsApp?.StopRecovery?.().catch(() => {})
    setRecoveryActive(false)
  }, [wailsApp])

  const retryFailed = useCallback(async () => {
    if (!outputDir || !wailsApp?.RetryFailedRecovery) return
    setRecoveryActive(true)
    setRecoveryProgress(INITIAL_RECOVERY_PROGRESS)
    setRecoveryRecords([])
    try {
      await wailsApp.RetryFailedRecovery(outputDir)
    } catch (err: any) {
      setRecoveryActive(false)
      toast.error(getFriendlyActionError('重试失败项', err))
    }
  }, [outputDir, wailsApp])

  const exportReport = useCallback(async () => {
    if (!outputDir || !wailsApp?.ExportRecoveryReport) return
    try {
      const path = await wailsApp.ExportRecoveryReport(outputDir)
      if (path) toast.success({ title: '报告已导出', description: path })
    } catch (err: any) {
      toast.error(getFriendlyActionError('导出恢复报告', err))
    }
  }, [outputDir, wailsApp])

  const openFolder = useCallback(
    (p: any) => {
      if (p) wailsApp?.OpenFolder?.(p).catch(() => {})
    },
    [wailsApp],
  )

  const requestPreview = useCallback(
    async (file: any) => {
      if (!file?.id || !wailsApp?.ReadFilePreview) return null
      const ext = (file.extension || '').toLowerCase()
      const mimeMap: Record<string, string> = {
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        gif: 'image/gif',
        bmp: 'image/bmp',
        webp: 'image/webp',
        tiff: 'image/tiff',
        tif: 'image/tiff',
        ico: 'image/x-icon',
        heic: 'image/heic',
        heif: 'image/heic',
        avif: 'image/avif',
      }
      const mime = mimeMap[ext] || 'application/octet-stream'
      const b64 = await wailsApp.ReadFilePreview(file.id, 2 * 1024 * 1024)
      if (!b64) return null
      return `data:${mime};base64,${b64}`
    },
    [wailsApp],
  )

  // ------------------------- 6. Session resume -------------------------
  const restoreSession = useCallback(() => {
    if (!pendingSession) return
    const idx = new Map<string, any>()
    ;(pendingSession.files || []).forEach((f: any) => {
      if (f?.id) idx.set(f.id, f)
    })
    fileIndexRef.current = idx
    setFiles(Array.from(idx.values()))
    setScanProgress({ ...INITIAL_SCAN_PROGRESS, ...(pendingSession.progress || {}) })
    setScanActive(false)
    if (pendingSession.drivePath) {
      const match = drives.find((d) => d.path === pendingSession.drivePath)
      setSelectedDrive(match || { path: pendingSession.drivePath, name: pendingSession.driveLabel })
    }
    setPendingSession(null)
    setPage('workbench')
    wailsApp?.DiscardSession?.().catch(() => {})
  }, [pendingSession, drives, wailsApp])

  const discardSession = useCallback(() => {
    wailsApp?.DiscardSession?.().catch(() => {})
    setPendingSession(null)
  }, [wailsApp])

  const resumeLastScan = useCallback(async () => {
    if (!pendingSession || !wailsApp?.ResumeLastScan) return
    resetScanState()
    setScanActive(true)
    setPage('workbench')
    if (pendingSession.drivePath) {
      const match = drives.find((d) => d.path === pendingSession.drivePath)
      setSelectedDrive(match || { path: pendingSession.drivePath, name: pendingSession.driveLabel })
    }
    try {
      await wailsApp.ResumeLastScan()
      setPendingSession(null)
    } catch (err: any) {
      setScanActive(false)
      toast.error(getFriendlyActionError('断点续扫', err))
      setPage('home')
    }
  }, [pendingSession, drives, wailsApp, resetScanState])

  // ------------------------- 7. Unified Tool Launcher -------------------------
  const handleRequestElevation = useCallback(async () => {
    if (!wailsApp?.RequestAdminElevation) {
      toast.warning('当前运行环境不支持一键提权，请使用管理员权限手动启动')
      return
    }
    setIsRequestingElevation(true)
    try {
      await wailsApp.RequestAdminElevation()
      toast.success({
        title: '已拉起管理员权限实例',
        description: '授权通过后新窗口会自动打开，当前窗口即将关闭。',
      })
    } catch (err) {
      toast.warning({
        title: '未完成权限授权',
        description: String(
          err instanceof Error ? err.message : err || '请重试或使用管理员权限启动',
        ),
        dedupeKey: 'elevation-failed',
      })
    } finally {
      setIsRequestingElevation(false)
    }
  }, [wailsApp])

  const handleOpenPermissionSettings = useCallback(async () => {
    if (!wailsApp?.OpenDiskPermissionSettings) {
      toast.warning('请手动打开「系统设置 → 隐私与安全性 → 完全磁盘访问权限」')
      return
    }
    try {
      await wailsApp.OpenDiskPermissionSettings()
      toast.info({
        title: '已打开系统权限设置',
        description: '请在「完全磁盘访问权限」中勾选本程序，重启后即可扫描物理盘。',
        dedupeKey: 'fda-settings',
      })
    } catch (err) {
      toast.warning({
        title: '打开系统设置失败',
        description: String(err instanceof Error ? err.message : err || ''),
      })
    }
  }, [wailsApp])

  const handleSelectTool = useCallback(
    (tool: ToolDef) => {
      setSelectedCategoryId(tool.categoryId)
      setSelectedToolId(tool.id)
      if (tool.target.kind === 'disk') {
        setPage('tool')
        return
      }
      if (tool.target.kind === 'modal') {
        if (tool.target.modalId === 'encrypted-volume') {
          setEncryptedModalInit(null)
        }
        setOpenMobileModal(tool.target.modalId)
        return
      }
      executeDirectAction(tool.target.actionId, {
        wailsApp,
        outputDir,
        drivePath: selectedDrive?.path || '',
        onOpenImage: selectImageFileAndScan,
        onScanImagePath: scanImagePath,
        onDuplicateGroups: setDuplicateGroups,
        onToolDialog: setToolDialog,
        onShowOnboarding: () => setShowOnboarding(true),
      })
    },
    [wailsApp, outputDir, selectedDrive, selectImageFileAndScan, scanImagePath],
  )

  const handleRunDiskTool = useCallback(
    async (diskMode: DiskToolMode, drive: BackendDrive) => {
      setSelectedDrive(drive)
      switch (diskMode) {
        case 'smart':
          setSmartModalDrive(drive)
          return
        case 'dump':
          setOpenMobileModal('disk-dump')
          return
        case 'gpt':
          await runGptRecover(wailsApp, drive.path)
          return
        case 'sed':
          await runSedCheck(wailsApp, drive.path)
          return
        case 'apfs':
          await runApfsSnapshots(wailsApp, drive.path)
          return
        default:
          return
      }
    },
    [wailsApp],
  )

  const statusTitle = useMemo(() => {
    if (bridgeState === 'loading') {
      return locale === 'en' ? 'Connecting to local recovery engine…' : '正在连接本地恢复引擎…'
    }
    if (bridgeState === 'error') {
      return locale === 'en' ? 'Local recovery engine unavailable' : '本地恢复引擎不可用'
    }
    if (page === 'workbench') {
      return scanActive
        ? `正在扫描 ${getDriveLabel(selectedDrive)} · ${Math.round(scanProgress.percent || 0)}%`
        : `${getDriveLabel(selectedDrive)} · 共 ${files.length.toLocaleString()} 个候选文件`
    }
    if (page === 'recovery') {
      return recoveryActive ? '正在恢复选中文件…' : '恢复报告'
    }
    return locale === 'en'
      ? 'Data Recovery Master — Backup · Recovery · Forensics'
      : '数据恢复大师 — 数据·备份·恢复·取证·寻踪'
  }, [
    bridgeState,
    locale,
    page,
    scanActive,
    selectedDrive,
    scanProgress.percent,
    files.length,
    recoveryActive,
  ])

  const hasActiveWorkbench =
    scanActive || recoveryActive || files.length > 0 || recoveryRecords.length > 0

  return (
    <div className="drm-shell">
      <TopBar
        theme={theme}
        resolvedTheme={resolvedTheme}
        onThemeChange={applyTheme}
        locale={locale}
        statusTitle={statusTitle}
        onOpenCommandPalette={() => setShowCommandPalette(true)}
        onGoHome={() => setPage('home')}
        inWorkbenchOrRecovery={page === 'workbench' || page === 'recovery'}
      />

      <div className="drm-body">
        <Sidebar
          resolvedTheme={resolvedTheme}
          locale={locale}
          onLocaleChange={applyLocale}
          appVersion={appVersion}
          page={page}
          selectedCategoryId={selectedCategoryId}
          onSelectHome={() => setPage('home')}
          onSelectCategory={(id) => {
            setSelectedCategoryId(id)
            setPage('category')
          }}
          onSelectWorkbench={() => setPage(recoveryActive ? 'recovery' : 'workbench')}
          hasActiveWorkbench={hasActiveWorkbench}
          scanActive={scanActive}
          recoveryActive={recoveryActive}
          isAdmin={isAdmin}
          bridgeState={bridgeState}
          activeTaskCount={mobileTasks.size}
          onToggleTasks={() => setTasksSidebarCollapsed((v) => !v)}
          onExportDiagnostics={() => openExportDiagnosticsDialog(wailsApp, setToolDialog)}
          onOpenAbout={() => setShowAboutModal(true)}
          onShowStatus={() => {
            toast.info({
              title: isAdmin ? '引擎运行正常（已提权）' : '引擎运行中（普通权限）',
              description: `平台：${platform || 'Desktop'} · 版本：${appVersion} · 已探测磁盘：${drives.length}`,
              action: !isAdmin
                ? {
                    label: '打开权限授权',
                    onClick: handleRequestElevation,
                  }
                : undefined,
            })
          }}
        />

        <main className="drm-main">
          <UpdateBanner
            updateInfo={updateInfo}
            updateDismissed={updateDismissed}
            setUpdateDismissed={setUpdateDismissed}
            downloadState={downloadState}
            downloadProgress={downloadProgress}
            pendingUpdate={pendingUpdate}
            busy={scanActive || recoveryActive}
            onDownload={() => {
              if (!updateInfo) return
              const asset = pickAssetForPlatform(updateInfo.assets || [], platform || 'windows')
              if (!asset) {
                toast.warning('未找到适合当前平台的更新资源，请访问发布页手动下载')
                return
              }
              setDownloadState('downloading')
              setDownloadProgress(null)
              wailsApp
                ?.DownloadUpdate?.(
                  updateInfo.latestVersion,
                  asset.downloadUrl || '',
                  asset.name || '',
                  asset.size || 0,
                )
                .catch((err: any) => {
                  setDownloadState('error')
                  toast.error('启动下载失败：' + (err?.message || err))
                })
            }}
            onRestart={() => {
              if (!globalThis.confirm?.('应用即将关闭并以新版本重启，继续吗？')) return
              wailsApp?.ApplyPendingUpdate?.().catch((err: any) => {
                toast.error('应用更新失败：' + (err?.message || err))
              })
            }}
            onCancelPending={() => {
              wailsApp?.CancelPendingUpdate?.().catch(() => {})
              setPendingUpdate(null)
              setDownloadState('idle')
            }}
            onOpenRelease={() => {
              if (!updateInfo?.downloadPage) return
              wailsApp?.OpenFolder?.(updateInfo.downloadPage).catch(() => {
                globalThis.navigator?.clipboard?.writeText?.(updateInfo.downloadPage)
                toast.success({
                  title: '下载页已复制到剪贴板',
                  description: updateInfo.downloadPage,
                })
              })
            }}
          />

          <div
            style={{
              flex: 1,
              minHeight: 0,
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {bridgeState === 'loading' && (
              <div className="blocker">
                <div className="app-brand__mark" style={{ width: 56, height: 56 }}>
                  <Shield size={26} />
                </div>
                <h2>正在连接本地恢复引擎…</h2>
                <p>首次启动需要加载 Wails 运行时，通常只需 1–2 秒。</p>
              </div>
            )}

            {bridgeState === 'error' && (
              <div className="blocker">
                <AlertTriangle size={44} style={{ color: 'var(--danger)' }} />
                <h2>无法连接本地恢复引擎</h2>
                <p>请从桌面应用程序启动本工具，浏览器直接预览无法执行真实磁盘恢复。</p>
                <pre>{bridgeError}</pre>
                <button
                  className="btn btn--primary"
                  onClick={() => globalThis.location?.reload?.()}
                >
                  重新连接
                </button>
              </div>
            )}

            {bridgeState === 'ready' && page === 'home' && (
              <HomePage
                resolvedTheme={resolvedTheme}
                locale={locale}
                drives={drives}
                isLoadingDrives={isLoadingDrives}
                driveLoadError={driveLoadError}
                isAdmin={isAdmin}
                platform={platform}
                pendingSession={pendingSession}
                shadowsCount={shadows.length}
                onSelectCategory={(id) => {
                  setSelectedCategoryId(id)
                  setPage('category')
                }}
                onSelectDriveAndOpenTool={(drive) => {
                  setSelectedDrive(drive)
                  setSelectedCategoryId('local')
                  setSelectedToolId('local-full-scan')
                  setPage('tool')
                }}
                onOpenImageFile={selectImageFileAndScan}
                onOpenModal={(modal) => setOpenMobileModal(modal)}
                onRefreshDrives={loadDrives}
                isRequestingElevation={isRequestingElevation}
                onRequestElevation={handleRequestElevation}
                onOpenPermissionSettings={handleOpenPermissionSettings}
                onRestoreSession={restoreSession}
                onDiscardSession={discardSession}
                onResumeScan={resumeLastScan}
              />
            )}

            {bridgeState === 'ready' && page === 'category' && (
              <CategoryPage
                categoryId={selectedCategoryId}
                resolvedTheme={resolvedTheme}
                locale={locale}
                selectedDrive={selectedDrive}
                drivesCount={drives.filter((d) => d.driveType !== 'dev-placeholder').length}
                onBackHome={() => setPage('home')}
                onSelectTool={handleSelectTool}
                onOpenImageFile={selectImageFileAndScan}
              />
            )}

            {bridgeState === 'ready' && page === 'tool' && (
              <ToolPage
                resolvedTheme={resolvedTheme}
                locale={locale}
                categoryId={selectedCategoryId}
                toolId={selectedToolId}
                drives={drives}
                isLoadingDrives={isLoadingDrives}
                selectedDrive={selectedDrive}
                isAdmin={isAdmin}
                platform={platform}
                encryptedVolumes={encryptedVolumes}
                shadows={shadows}
                wailsApp={wailsApp}
                onBackToCategory={() => setPage(selectedCategoryId ? 'category' : 'home')}
                onSelectDrive={setSelectedDrive}
                onRefreshDrives={loadDrives}
                onOpenMultiDisk={() => setOpenMobileModal('multi-disk-scan')}
                onOpenImageFile={selectImageFileAndScan}
                onOpenSmartModal={(drive) => setSmartModalDrive(drive)}
                onStartScan={startScan}
                onRunDiskTool={handleRunDiskTool}
                onScanShadow={scanShadow}
                isRequestingElevation={isRequestingElevation}
                onRequestElevation={handleRequestElevation}
                onOpenPermissionSettings={handleOpenPermissionSettings}
                onUnlockBitLocker={unlockBitLockerAndScan}
                onUnlockBitLockerMemory={unlockBitLockerMemoryAndScan}
                onOpenEncryptedVolumeModal={(kind, drivePath, offsetHex) => {
                  setEncryptedModalInit({ kind, drivePath, offsetHex })
                  setOpenMobileModal('encrypted-volume')
                }}
              />
            )}

            {bridgeState === 'ready' && page === 'workbench' && (
              <Workbench
                selectedDrive={selectedDrive}
                scanActive={scanActive}
                scanProgress={scanProgress}
                bitlockerState={bitlockerState}
                files={files}
                outputDir={outputDir}
                outputValidation={outputValidation}
                outputFreeSpace={outputFreeSpace}
                onStopScan={stopScan}
                onStartRecovery={startRecovery}
                onSelectOutputDir={selectOutputDir}
                onBackToWelcome={() => safeBackToToolOrHome('tool')}
                onRequestPreview={requestPreview}
              />
            )}

            {bridgeState === 'ready' && page === 'recovery' && (
              <RecoveryPage
                isActive={recoveryActive}
                progress={recoveryProgress}
                records={recoveryRecords}
                outputDir={outputDir}
                onStopRecovery={stopRecovery}
                onForceComplete={async () => {
                  if (wailsApp?.GetLastRecoveryRecords) {
                    try {
                      const list = await wailsApp.GetLastRecoveryRecords()
                      if (list && list.length > 0) setRecoveryRecords(list)
                    } catch {
                      /* noop */
                    }
                  }
                  setRecoveryActive(false)
                }}
                onOpenFolder={openFolder}
                onRetryFailed={retryFailed}
                onExportReport={exportReport}
                onBackToWorkbench={() => setPage('workbench')}
                onNewScan={() => {
                  resetScanState()
                  setRecoveryRecords([])
                  setSelectedDrive(null)
                  setOutputDir('')
                  setOutputValidation('')
                  setOutputFreeSpace(null)
                  setPage('home')
                }}
              />
            )}
          </div>
        </main>
      </div>

      <AppFooter
        resolvedTheme={resolvedTheme}
        locale={locale}
        page={page}
        selectedCategoryId={selectedCategoryId}
        selectedToolId={selectedToolId}
        selectedDrive={selectedDrive}
        scanActive={scanActive}
        scanPercent={scanProgress.percent || 0}
        filesFound={files.length}
        recoveryActive={recoveryActive}
        appVersion={appVersion}
        platform={platform}
      />

      {/* New UI Modals */}
      <SmartModal
        drive={smartModalDrive}
        wailsApp={wailsApp}
        resolvedTheme={resolvedTheme}
        locale={locale}
        onClose={() => setSmartModalDrive(null)}
      />

      <AboutModal
        open={showAboutModal}
        wailsApp={wailsApp}
        appVersion={appVersion}
        platform={platform}
        isAdmin={isAdmin}
        resolvedTheme={resolvedTheme}
        locale={locale}
        onClose={() => setShowAboutModal(false)}
        onUpdateFound={(info) => {
          setUpdateInfo(info)
          setUpdateDismissed(false)
        }}
      />

      <OnboardingOverlay
        open={showOnboarding && bridgeState === 'ready'}
        resolvedTheme={resolvedTheme}
        locale={locale}
        drivesCount={drives.filter((d) => d.driveType !== 'dev-placeholder').length}
        isAdmin={isAdmin}
        platform={platform}
        bridgeReady={bridgeState === 'ready'}
        onDismiss={dismissOnboarding}
      />

      <CommandPalette
        open={showCommandPalette}
        resolvedTheme={resolvedTheme}
        locale={locale}
        onClose={() => setShowCommandPalette(false)}
        onSelectTool={handleSelectTool}
      />

      {/* Mobile / Remote / Advanced Modals */}
      {openMobileModal === 'cloud' && (
        <CloudBackupsModal
          wailsApp={wailsApp}
          onClose={() => setOpenMobileModal(null)}
          onStartedScan={() => setPage('workbench')}
        />
      )}
      {openMobileModal === 'nas-smb' && (
        <NASScanModal
          kind="smb"
          wailsApp={wailsApp}
          onClose={() => setOpenMobileModal(null)}
          onStarted={() => {
            resetScanState()
            setScanActive(true)
            setPage('workbench')
          }}
        />
      )}
      {openMobileModal === 'nas-nfs' && (
        <NASScanModal
          kind="nfs"
          wailsApp={wailsApp}
          onClose={() => setOpenMobileModal(null)}
          onStarted={() => {
            resetScanState()
            setScanActive(true)
            setPage('workbench')
          }}
        />
      )}
      {openMobileModal === 'android-dump' && (
        <AndroidDumpModal
          wailsApp={wailsApp}
          outputDir={outputDir}
          onClose={() => setOpenMobileModal(null)}
          onStarted={() => setPage('workbench')}
        />
      )}
      {openMobileModal === 'ios-backup' && (
        <IOSBackupModal
          wailsApp={wailsApp}
          outputDir={outputDir}
          onClose={() => setOpenMobileModal(null)}
          onStarted={() => setPage('workbench')}
        />
      )}
      {openMobileModal === 'ptp-camera' && (
        <PTPCameraModal
          wailsApp={wailsApp}
          outputDir={outputDir}
          onClose={() => setOpenMobileModal(null)}
          onStarted={() => setPage('workbench')}
        />
      )}
      {openMobileModal === 'adb-pull' && (
        <ADBPullModal
          wailsApp={wailsApp}
          outputDir={outputDir}
          onClose={() => setOpenMobileModal(null)}
          onStarted={() => setPage('workbench')}
        />
      )}
      {openMobileModal === 'disk-dump' && (
        <DiskDumpModal
          wailsApp={wailsApp}
          selectedDrive={selectedDrive}
          onClose={() => setOpenMobileModal(null)}
        />
      )}
      {openMobileModal === 'ocr-search' && (
        <OCRSearchModal
          wailsApp={wailsApp}
          outputDir={outputDir}
          onClose={() => setOpenMobileModal(null)}
        />
      )}
      {openMobileModal === 'multi-disk-scan' && (
        <MultiDiskScanModal
          wailsApp={wailsApp}
          drives={drives}
          onClose={() => setOpenMobileModal(null)}
        />
      )}
      {openMobileModal === 'encrypted-volume' && (
        <EncryptedVolumeModal
          wailsApp={wailsApp}
          selectedDrive={
            encryptedModalInit?.drivePath
              ? { path: encryptedModalInit.drivePath, name: encryptedModalInit.drivePath }
              : selectedDrive
          }
          initialKind={encryptedModalInit?.kind}
          initialOffsetHex={encryptedModalInit?.offsetHex}
          onClose={() => {
            setOpenMobileModal(null)
            setEncryptedModalInit(null)
          }}
          onStarted={(label) => {
            setSelectedDrive({
              path: encryptedModalInit?.drivePath || selectedDrive?.path || '',
              name: label,
            })
            resetScanState()
            setScanActive(true)
            setPage('workbench')
          }}
        />
      )}
      {openMobileModal === 'raid-assemble' && (
        <RAIDAssembleModal
          wailsApp={wailsApp}
          drives={drives}
          onClose={() => setOpenMobileModal(null)}
          onStarted={(label) => {
            setSelectedDrive({ path: 'raid://virtual', name: label })
            resetScanState()
            setScanActive(true)
            setPage('workbench')
          }}
        />
      )}

      <TasksSidebar
        tasks={mobileTasks}
        history={taskHistory}
        collapsed={tasksSidebarCollapsed}
        onToggleCollapsed={() => setTasksSidebarCollapsed((v) => !v)}
        onDismiss={dismissTask}
        onDismissHistory={dismissHistoryTask}
        onCancel={cancelTask}
      />

      <ToastViewport />

      {duplicateGroups && (
        <DuplicateImagesModal
          groups={duplicateGroups}
          wailsApp={wailsApp}
          onClose={() => setDuplicateGroups(null)}
        />
      )}

      {toolDialog && (
        <ToolDialog {...toolDialog} wailsApp={wailsApp} onClose={() => setToolDialog(null)} />
      )}

      {showCloseConfirm && (
        <CloseConfirmModal
          scanActive={scanActive}
          onMinimize={() => {
            setShowCloseConfirm(false)
            wailsApp?.MinimizeWindow?.()
          }}
          onExit={async () => {
            setShowCloseConfirm(false)
            if (scanActive && wailsApp?.StopScan) {
              try {
                await wailsApp.StopScan()
              } catch {
                /* noop */
              }
            }
            wailsApp?.ConfirmExit?.()
          }}
          onCancel={() => setShowCloseConfirm(false)}
        />
      )}
    </div>
  )
}
