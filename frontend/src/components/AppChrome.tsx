import React from 'react'

/**
 * CloseConfirmModal v2.8.16: 关闭按钮二次确认
 * 防扫描跑到一半被误关。
 */
export function CloseConfirmModal({
  scanActive,
  onMinimize,
  onExit,
  onCancel,
}: {
  scanActive: boolean
  onMinimize: () => void
  onExit: () => void
  onCancel: () => void
}) {
  return (
    <div className="preview-modal" role="dialog" aria-label="关闭确认">
      <div className="preview-modal__inner" style={{ maxWidth: 460, width: '92%' }}>
        <div className="preview-modal__header">
          <div className="preview-modal__title">
            {scanActive ? '扫描进行中，确认要关闭吗？' : '关闭应用？'}
          </div>
        </div>
        <div className="preview-modal__body" style={{ padding: '18px 20px', display: 'block' }}>
          <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
            {scanActive ? (
              <>
                当前有扫描任务正在执行。<b>退出应用会丢失扫描进度</b>，下次需要从头重扫
                （或从断点续扫）。
                <br />
                你也可以选择“最小化”，扫描会在后台继续。
              </>
            ) : (
              '你想要退出应用，还是只把窗口最小化到任务栏？'
            )}
          </p>
        </div>
        <div
          className="preview-modal__footer"
          style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', padding: '12px 20px' }}
        >
          <button className="btn btn--ghost" onClick={onCancel}>
            取消
          </button>
          <button className="btn btn--ghost" onClick={onMinimize}>
            最小化
          </button>
          <button className="btn btn--primary" onClick={onExit}>
            {scanActive ? '强制退出' : '退出应用'}
          </button>
        </div>
      </div>
    </div>
  )
}

/* ======================================================================
   UpdateBanner —— 三态顶栏：
     - 发现新版（点击“下载”）
     - 下载中（显示进度）
     - 已下载好（点击“立即重启应用”）
   在扫描 / 恢复期间自动隐藏，避免干扰长任务
   ====================================================================== */
export function UpdateBanner({
  updateInfo,
  updateDismissed,
  setUpdateDismissed,
  downloadState,
  downloadProgress,
  pendingUpdate,
  busy,
  onDownload,
  onRestart,
  onCancelPending,
  onOpenRelease,
}: any) {
  if (busy) return null

  if (pendingUpdate && pendingUpdate.version) {
    return (
      <div className="update-banner update-banner--ready">
        <span>
          新版 <b>{pendingUpdate.version}</b> 已下载完成，重启后生效
        </span>
        <button className="btn btn--sm btn--primary" onClick={onRestart}>
          立即重启应用
        </button>
        <button className="btn btn--sm btn--ghost" onClick={onCancelPending}>
          放弃更新
        </button>
      </div>
    )
  }

  if (downloadState === 'downloading') {
    const pct =
      downloadProgress && downloadProgress.bytesTotal > 0
        ? Math.round((downloadProgress.bytesDone / downloadProgress.bytesTotal) * 100)
        : 0
    const speed = downloadProgress?.speed || 0
    const speedTxt = speed > 0 ? `${(speed / 1024 / 1024).toFixed(1)} MB/s` : ''
    return (
      <div className="update-banner update-banner--downloading">
        <span>
          正在下载新版 {updateInfo?.latestVersion}：<b>{pct}%</b> {speedTxt}
        </span>
      </div>
    )
  }

  if (updateInfo && updateInfo.hasUpdate && !updateDismissed) {
    return (
      <div className="update-banner update-banner--available">
        <span>
          新版 <b>{updateInfo.latestVersion}</b> 可用
          {updateInfo.currentVersion && (
            <span className="muted">（当前 {updateInfo.currentVersion}）</span>
          )}
        </span>
        <button
          className="btn btn--sm btn--primary"
          onClick={onDownload}
          disabled={downloadState === 'downloading'}
        >
          后台下载，下次重启自动应用
        </button>
        <button className="btn btn--sm" onClick={onOpenRelease}>
          查看发布说明
        </button>
        <button className="btn btn--sm btn--ghost" onClick={() => setUpdateDismissed(true)}>
          稍后
        </button>
      </div>
    )
  }

  return null
}

// pickAssetForPlatform 根据平台名从 release assets 里挑最匹配的那个。
export function pickAssetForPlatform(assets: any[] | undefined, platform: string) {
  if (!Array.isArray(assets) || assets.length === 0) return null
  const plat = String(platform || '').toLowerCase()
  const priorityKeywords =
    plat === 'windows'
      ? ['windows-amd64', 'windows-arm64', 'win-', '.exe']
      : plat === 'darwin'
        ? ['darwin', 'macos', '.dmg', 'mac-']
        : plat === 'linux'
          ? ['linux-amd64', 'linux-arm64', '.tar.gz', '.AppImage']
          : []
  for (const kw of priorityKeywords) {
    const match = assets.find((a) =>
      String(a.name || '')
        .toLowerCase()
        .includes(kw),
    )
    if (match) return match
  }
  return assets[0]
}
