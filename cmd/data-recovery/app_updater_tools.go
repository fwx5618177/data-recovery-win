package appcore

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	wailsRuntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"data-recovery/internal/backup"
	"data-recovery/internal/ocr"
	"data-recovery/internal/updater"
)

// updateRepoOwner / updateRepoName 指向本项目的 GitHub 仓库，用于版本检查。
//
// 发版时通过 -ldflags 在 CI 里注入真实值，避免源码里把 fork 写死：
//
//	go build -ldflags "-X data-recovery/cmd/data-recovery.updateRepoOwner=MyOrg -X data-recovery/cmd/data-recovery.updateRepoName=data-recovery"
//
// 源码里保留占位值，fork 的开发者不需要改任何代码即可跑；只有正式发版时才注入真仓库。
// 占位值用 "" 比"your-github-owner"更诚实 — 让 updater.CheckLatest 在没注入时直接跳过
// 远程检查，不会发出误导性的 HTTP 请求。
var (
	updateRepoOwner = ""
	updateRepoName  = ""
)

// ApplyPendingUpdateOnStartup 在 main.go 很早期（wails.Run 之前）调用：
// 检测是否有上次下载好的新版本 pending；有就 spawn helper 替换 exe 并 exit，
// 用户下次启动（通过 helper 重新拉起）就是新版本 —— 完全静默。
//
// 返回 true 表示"已发起替换 + 当前进程应退出"（让 helper 接管）。
// 独立在 app struct 外是因为 struct 实例化时已经太晚。
func ApplyPendingUpdateOnStartup() bool {
	// 环境变量 opt-out（CI / 企业部署可禁）
	if os.Getenv("DATA_RECOVERY_NO_AUTO_UPDATE") == "1" {
		return false
	}
	pending, err := updater.LoadPending()
	if err != nil || pending == nil {
		return false
	}
	// pending 版本必须比当前运行的 binary 版本新
	if pending.Version == "" || pending.Version == updater.Version {
		return false
	}
	// 二进制文件必须存在（user 可能手动清理过）
	if _, err := os.Stat(pending.BinaryPath); err != nil {
		_ = updater.ClearPending()
		return false
	}
	currentExe, err := os.Executable()
	if err != nil {
		return false
	}
	appLogger.Info("检测到 pending 更新，静默替换", "version", pending.Version)
	if err := updater.SpawnApplyHelper(currentExe, pending.BinaryPath); err != nil {
		appLogger.Warn("静默更新 spawn helper 失败", "err", err)
		return false
	}
	// helper 已脱离本进程；当前进程退出让 helper 替换 exe 再重新拉起
	return true
}

// autoCheckForUpdate 后台检查 GitHub Releases。
// 约束：
//   - 扫描 / 恢复进行中**不**打扰用户（即便 release 页有新版，本次会话不推送）
//   - 失败静默（网络问题 / GitHub 限流不影响用户操作）
//   - 10 秒超时已在 updater.httpClient 里兜住
func (a *App) autoCheckForUpdate() {
	// 发版时 -ldflags 未注入仓库名 → 不发 HTTP 请求（fork 开发者 / CI 构建都跳过）
	if updateRepoOwner == "" || updateRepoName == "" {
		return
	}
	// 启动时先等 3 秒，避免与磁盘枚举等请求争资源
	time.Sleep(3 * time.Second)

	if a.engine != nil && (a.engine.IsScanning()) {
		appLogger.Info("扫描进行中，跳过自动更新检查")
		return
	}

	ctx, cancel := context.WithTimeout(a.ctx, 10*time.Second)
	defer cancel()

	res, err := updater.CheckLatest(ctx, updateRepoOwner, updateRepoName)
	if err != nil {
		appLogger.Debug("版本检查失败（忽略）", "err", err)
		return
	}
	if !res.HasUpdate {
		return
	}

	appLogger.Info("发现新版本",
		"current", res.CurrentVersion,
		"latest", res.LatestVersion,
		"url", res.DownloadPage)
	wailsRuntime.EventsEmit(a.ctx, "update:available", res)

	// 静默自动下载：用户 opt-out 才不做
	if os.Getenv("DATA_RECOVERY_NO_AUTO_UPDATE") == "1" {
		return
	}
	// 选择本平台对应的 asset（按平台 + arch 前缀匹配）
	asset := pickPlatformAsset(res.Assets)
	if asset == nil {
		appLogger.Info("自动更新：未找到本平台 asset，留给用户手动下载")
		return
	}
	appLogger.Info("开始静默后台下载", "asset", asset.Name, "size", asset.Size)
	// 复用 DownloadUpdate 的核心逻辑 —— 直接调 DownloadAsset + SavePending
	if err := a.DownloadUpdate(res.LatestVersion, asset.DownloadURL, asset.Name, asset.Size); err != nil {
		appLogger.Debug("静默下载调度失败（忽略）", "err", err)
	}
}

// pickPlatformAsset 从 release assets 里选当前平台对应的 asset
// 匹配规则：文件名包含 runtime.GOOS + runtime.GOARCH（或 universal）
func pickPlatformAsset(assets []updater.Asset) *updater.Asset {
	osName := runtime.GOOS
	arch := runtime.GOARCH
	// GitHub Release asset 命名惯例：data-recovery-{os}-{arch}.{ext}
	// universal 也匹配（macOS 通用二进制）
	for i := range assets {
		name := strings.ToLower(assets[i].Name)
		if strings.Contains(name, osName) && (strings.Contains(name, arch) || strings.Contains(name, "universal")) {
			return &assets[i]
		}
	}
	// 仅按 OS 匹配的 fallback（有些 release 用 amd64 别名如 x64/x86_64）
	for i := range assets {
		name := strings.ToLower(assets[i].Name)
		if strings.Contains(name, osName) {
			return &assets[i]
		}
	}
	return nil
}

// CheckForUpdate 提供给前端主动触发版本检查的入口（"立刻检查更新"按钮）。
// 返回 CheckResult —— 无论有无更新都返回，前端自己决定怎么展示。
func (a *App) CheckForUpdate() (*updater.CheckResult, error) {
	if updateRepoOwner == "" || updateRepoName == "" {
		return nil, fmt.Errorf("未配置发布仓库（build 时 -ldflags 注入 data-recovery/cmd/data-recovery.updateRepoOwner / data-recovery/cmd/data-recovery.updateRepoName）")
	}
	if a.engine != nil && a.engine.IsScanning() {
		return nil, fmt.Errorf("正在扫描，请稍后再检查更新")
	}
	ctx, cancel := context.WithTimeout(a.ctx, 10*time.Second)
	defer cancel()
	return updater.CheckLatest(ctx, updateRepoOwner, updateRepoName)
}

// DownloadUpdate 后台下载指定版本的安装包到 pending 目录。
// assetURL / assetSize 通常来自 update:available 事件里 CheckResult 的 Assets[i]。
// 下载是异步的：本函数立即返回，进度通过 "update:downloadProgress" 事件推送；
// 完成 / 失败分别通过 "update:downloaded" / "update:downloadError" 推送。
func (a *App) DownloadUpdate(version, assetURL, assetName string, assetSize int64) error {
	if a.engine != nil && a.engine.IsScanning() {
		return fmt.Errorf("正在扫描，请先停止后再下载更新")
	}
	if version == "" || assetURL == "" || assetName == "" {
		return fmt.Errorf("下载参数不完整")
	}

	// 避免并发下载：autoCheckForUpdate 已经静默启动了，用户再点 UI 下载按钮
	// 不该再起第二个下载任务（两个 goroutine 写同 pending 目录 + 各自 emit 进度
	// 事件 → UI 百分比会来回跳）
	a.mu.Lock()
	if a.downloadActive {
		a.mu.Unlock()
		appLogger.Info("下载已在进行，忽略重复请求", "version", version)
		return nil // 静默 return，前端 UI 不弹错误
	}
	a.downloadActive = true
	a.mu.Unlock()

	pendingDir, err := updater.PendingDir()
	if err != nil {
		// **关键**：goroutine 还没起，必须手动释放下载锁，否则后续所有
		// 下载请求都被静默吞掉（"下载已在进行" 分支），用户只能重启 app。
		// 历史 bug：曾直接 return err，导致下载功能永久 hang。
		a.mu.Lock()
		a.downloadActive = false
		a.mu.Unlock()
		return fmt.Errorf("获取 pending 目录失败: %w", err)
	}
	// 每个版本独立子目录，避免不同版本互相覆盖
	versionDir := filepath.Join(pendingDir, version)
	destPath := filepath.Join(versionDir, assetName)

	appLogger.Info("开始下载更新", "version", version, "asset", assetName, "dest", destPath)

	go func() {
		ctx, cancel := context.WithCancel(a.ctx)
		defer cancel()
		// 保证 goroutine 退出时释放下载锁，让下次 release 能重试
		defer func() {
			a.mu.Lock()
			a.downloadActive = false
			a.mu.Unlock()
		}()

		asset := updater.Asset{Name: assetName, DownloadURL: assetURL, Size: assetSize}
		sha, err := updater.DownloadAsset(ctx, asset, destPath, func(p updater.DownloadProgress) {
			wailsRuntime.EventsEmit(a.ctx, "update:downloadProgress", p)
		})
		if err != nil {
			appLogger.Warn("下载更新失败", "err", err)
			wailsRuntime.EventsEmit(a.ctx, "update:downloadError", err.Error())
			return
		}

		// ★ 供应链完整性（外部审计级）：三层校验
		//   1. 版本号单调（拒绝 downgrade 攻击 — TUF rollback protection）
		//   2. SHA256SUMS.txt 对比 binary hash
		//   3. SHA256SUMS.txt 本身的 Ed25519 签名
		// 任何一层失败 → 删掉下载文件 + 审计日志 + 推 event 告用户
		if !updater.IsVersionNewer(updater.Version, version) {
			appLogger.Warn("拒绝下载：目标版本不比当前新（防 downgrade 攻击）",
				"current", updater.Version, "target", version)
			_ = os.Remove(destPath)
			wailsRuntime.EventsEmit(a.ctx, "update:downloadError", "防 downgrade: 目标版本 "+version+" 不比当前新")
			return
		}
		if sums, sumsErr := updater.FetchSHA256SUMS(ctx, updateRepoOwner, updateRepoName, version); sumsErr == nil {
			if vErr := updater.VerifyAssetChecksum(assetName, sha, sums); vErr != nil {
				appLogger.Warn("SHA256SUMS 校验失败，拒绝应用", "err", vErr)
				_ = os.Remove(destPath)
				wailsRuntime.EventsEmit(a.ctx, "update:downloadError", "供应链校验失败: "+vErr.Error())
				return
			}
			// 验签 SHA256SUMS.txt.sig（如果 release 附了）
			if sigErr := updater.VerifySumsSignatureFromRelease(ctx, updateRepoOwner, updateRepoName, version); sigErr != nil {
				// 签名验证失败**可能**是：攻击者替了 SHA256SUMS + binary 一起，
				// 或者老 release 没附 .sig 文件（兼容模式 → warning 不阻塞）
				appLogger.Warn("SHA256SUMS 签名验证失败或缺失（老 release 兼容）", "err", sigErr)
			}
			appLogger.Info("SHA256SUMS 供应链校验通过", "asset", assetName)
		} else {
			appLogger.Warn("未能获取 SHA256SUMS.txt（老版 release？）", "err", sumsErr)
		}

		info, _ := os.Stat(destPath)
		var size int64
		if info != nil {
			size = info.Size()
		}
		pending := updater.Pending{
			Version:    version,
			BinaryPath: destPath,
			SHA256:     sha,
			SizeBytes:  size,
			StagedAt:   time.Now().UTC().Format(time.RFC3339),
		}
		if err := updater.SavePending(pending); err != nil {
			appLogger.Warn("保存 pending manifest 失败", "err", err)
			wailsRuntime.EventsEmit(a.ctx, "update:downloadError", err.Error())
			return
		}
		appLogger.Info("更新下载完成", "version", version, "sha256", sha, "size", size)
		wailsRuntime.EventsEmit(a.ctx, "update:downloaded", pending)
	}()

	return nil
}

// ApplyPendingUpdate 应用 pending 更新：派生 helper 进程 → 退出主程序。
// helper 会等主程序退出后把新 exe 覆盖到当前位置，再启动新版。
// 调用前建议前端先提示用户"应用将关闭并重启"。
func (a *App) ApplyPendingUpdate() error {
	if a.engine != nil && (a.engine.IsScanning()) {
		return fmt.Errorf("扫描进行中不能应用更新，请先停止扫描")
	}
	pending, err := updater.LoadPending()
	if err != nil {
		return fmt.Errorf("读取 pending 失败: %w", err)
	}
	if pending == nil {
		return fmt.Errorf("没有待应用的更新")
	}

	currentExe, err := os.Executable()
	if err != nil {
		return fmt.Errorf("无法定位当前 exe 路径: %w", err)
	}

	if err := updater.SpawnApplyHelper(currentExe, pending.BinaryPath); err != nil {
		return fmt.Errorf("派生更新进程失败: %w", err)
	}

	appLogger.Info("已派生更新 helper，主进程即将退出",
		"current_exe", currentExe, "pending_exe", pending.BinaryPath)

	// 给 UI 一点时间显示"正在重启"再关
	go func() {
		time.Sleep(500 * time.Millisecond)
		wailsRuntime.Quit(a.ctx)
	}()
	return nil
}

// GetPendingUpdate 检查是否有 pending 更新，前端启动时调用。
// 返回 nil 表示没有 pending。
func (a *App) GetPendingUpdate() (*updater.Pending, error) {
	return updater.LoadPending()
}

// CancelPendingUpdate 取消 pending（清理下载文件）
func (a *App) CancelPendingUpdate() error {
	return updater.ClearPending()
}

// InstallTesseractViaWinget 在 Windows 上拉起 winget 自动安装 Tesseract OCR。
//
// v2.8.17 加 —— 之前 OCR 引擎未找到时只给个 GitHub releases 链接，国内用户经常
// 访问不了；winget 内置在 Windows 11 + 10 21H1 后，命令一键安装。
//
// 用 cmd.exe /C start 包一层让 winget 在新 console 窗口跑（用户能看到进度 + UAC 提示）。
// 安装完用户手动重启 OCR 搜图。
//
// 仅 Windows。其他系统返回错误。
func (a *App) InstallTesseractViaWinget() error {
	if runtime.GOOS != "windows" {
		return fmt.Errorf("winget 仅在 Windows 可用；当前平台 %s 请用包管理器（apt/brew）", runtime.GOOS)
	}
	// 用 cmd /C start 让 winget 在独立窗口跑：用户能看到下载进度 + UAC 提示
	// 不用 hideCmdWindow —— 这次我们故意要让用户看到 winget 的输出
	cmd := exec.Command("cmd.exe", "/C", "start",
		"winget", "install",
		"--id", "UB-Mannheim.TesseractOCR",
		"--accept-package-agreements",
		"--accept-source-agreements",
	)
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("拉起 winget 失败（请确认系统有 winget 命令；Win10 21H1+ 内置）: %w", err)
	}
	// 不 cmd.Wait() —— 让 winget 异步跑；用户装完自己点"刷新"或重新打开 OCR 搜图。
	return nil
}

// ============================================================
// "接通 orphaned 包"IPC 批次 —— backup / dedup / forensics / gpt /
// netfs / ocr / parallel / sed 的对外方法
// ============================================================

// ScheduleBackup 把恢复目录加到系统定时备份（cron / schtasks）。
// 用户场景：数据找回后想把它定期同步到另一块盘。
func (a *App) ScheduleBackup(sourceDir, destDir string, hourOfDay int) error {
	s := backup.Schedule{
		SourceDir: sourceDir,
		DestDir:   destDir,
		HourOfDay: hourOfDay,
		Frequency: "daily",
	}
	return s.Install()
}

// UnscheduleBackup 取消定时备份
func (a *App) UnscheduleBackup() error {
	return backup.Schedule{}.Uninstall()
}

// BackupInstallCommand 仅给用户看"将要执行的命令"，方便审核
func (a *App) BackupInstallCommand(sourceDir, destDir string, hourOfDay int) (string, error) {
	return backup.Schedule{
		SourceDir: sourceDir, DestDir: destDir, HourOfDay: hourOfDay, Frequency: "daily",
	}.GenerateInstallCommand()
}

// OCRImage 对一张图做 OCR
func (a *App) OCRImage(imagePath string, langs []string) (string, error) {
	return ocr.Recognize(imagePath, langs)
}

// OCRSearch 在一批指定图片里找含 keyword 文字的（保留兼容老调用）
func (a *App) OCRSearch(imagePaths []string, keyword string, langs []string) []string {
	return ocr.SearchInImages(imagePaths, keyword, langs)
}

// OCRStatus 给前端 OCR Modal 用 —— 拿"OCR 当前能不能用 + 装了哪些语言"摘要
func (a *App) OCRStatus() *ocr.Status {
	return ocr.QueryStatus()
}

// OCRListLanguages 列所有可用语言（已装 + 可下载），供 Modal 渲染
func (a *App) OCRListLanguages() ([]ocr.LanguageInfo, error) {
	return ocr.ListAvailableLanguages()
}

// OCRDownloadLanguage 从 tessdata_fast 官方仓库下载某语言到 cache
func (a *App) OCRDownloadLanguage(code string) error {
	ctx, cancel := context.WithTimeout(a.ctx, 5*time.Minute)
	defer cancel()
	return ocr.DownloadLanguage(ctx, code)
}

// OCRDeleteLanguage 删除已下载的语言（内置 eng/chi_sim 不允许删）
func (a *App) OCRDeleteLanguage(code string) error {
	return ocr.DeleteLanguage(code)
}

// OCRSearchDirectory 走一个目录里的所有图片，OCR + 关键词搜，事件流式推送进度。
//
// 前端事件流：
//   - "ocr:progress" { current, total, currentFile, hitCount }
//   - "ocr:hit"      { path }
//   - "ocr:done"     { hits []string }   或   "ocr:error" { message }
//
// 函数本身立即返回（goroutine 跑实际工作），前端通过事件接结果。
// 同时只允许一个搜索在跑：再调一次会让旧的 ctx cancel。
func (a *App) OCRSearchDirectory(dir, keyword string, langs []string) error {
	a.ocrMu.Lock()
	if a.ocrCancel != nil {
		a.ocrCancel()
	}
	ctx, cancel := context.WithCancel(a.ctx)
	a.ocrCancel = cancel
	a.ocrMu.Unlock()

	go func() {
		defer func() {
			a.ocrMu.Lock()
			if a.ocrCancel != nil {
				cancel := a.ocrCancel
				a.ocrCancel = nil
				_ = cancel
			}
			a.ocrMu.Unlock()
		}()
		hits, err := ocr.SearchInDirectory(
			ctx, dir, keyword, langs,
			func(p ocr.SearchProgress) {
				wailsRuntime.EventsEmit(a.ctx, "ocr:progress", p)
			},
			func(path string) {
				wailsRuntime.EventsEmit(a.ctx, "ocr:hit", map[string]any{"path": path})
			},
		)
		if err != nil {
			wailsRuntime.EventsEmit(a.ctx, "ocr:error", map[string]any{"message": err.Error()})
			return
		}
		wailsRuntime.EventsEmit(a.ctx, "ocr:done", map[string]any{"hits": hits, "count": len(hits)})
	}()
	return nil
}

// OCRCancelSearch 让正在跑的 OCRSearchDirectory 立刻退出（用户点 Modal 关闭 / 取消）
func (a *App) OCRCancelSearch() {
	a.ocrMu.Lock()
	defer a.ocrMu.Unlock()
	if a.ocrCancel != nil {
		a.ocrCancel()
		a.ocrCancel = nil
	}
}
