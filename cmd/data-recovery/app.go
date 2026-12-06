package appcore

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync"
	"time"

	wailsRuntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"data-recovery/internal/disk"
	"data-recovery/internal/forensics"
	"data-recovery/internal/logging"
	"data-recovery/internal/recovery"
	"data-recovery/internal/scanevent"
	"data-recovery/internal/session"
	"data-recovery/internal/types"
	"data-recovery/internal/updater"
)

var appLogger = logging.L().With("component", "app")

// App 是 Wails 绑定的核心结构体，作为前端和后端之间的桥梁。
// 它负责暴露方法供前端 JS 调用，并通过 Wails runtime events 向前端推送实时进度。
type App struct {
	ctx    context.Context
	engine *recovery.Engine
	store  *session.Store

	mu sync.Mutex

	// 当前扫描上下文（供会话持久化使用）
	currentDrive types.DriveInfo
	currentMode  string

	// 扫描过程中最新一次进度/累积文件，用于周期性持久化
	scanSnapshotMu sync.Mutex
	scanProgress   types.ScanProgress
	scanFiles      []*types.RecoveredFile
	scanActive     bool

	// 可选载入的 NSRL 良性 hash 库（取证场景用）
	nsrlDB *forensics.NSRLDB

	// 下载是否进行中 —— 防止 autoCheckForUpdate 静默下载后，用户点"下载"
	// 按钮又触发一次，两个下载并发写同 pending 目录 → 进度回退 bug
	downloadActive bool

	// NAS 扫描的 cancel 函数（Batch 2）；一次只有一个 SMB/NFS 扫描在跑
	smbScanCancel context.CancelFunc
	nfsScanCancel context.CancelFunc

	// iOS 备份扫描的 cancel（Batch 3）
	iosScanCancel context.CancelFunc

	// OCR 搜图的 cancel（v2.8.4）
	ocrMu     sync.Mutex
	ocrCancel context.CancelFunc

	// 多盘并行扫描的 cancel（v2.8.5）—— 同时只允许一个 multi-disk 任务
	parallelMu     sync.Mutex
	parallelCancel context.CancelFunc

	// 查找重复图片的 cancel（v2.8.39）—— 用户关闭"正在扫描"toast 时调
	// CancelFindDuplicateImages，让后台 filepath.Walk + hash 立刻退出，
	// 不再继续吃 IO。
	dedupMu     sync.Mutex
	dedupCancel context.CancelFunc

	// scan:fileFound 后台批量发送（v2.8.40 加 / v2.8.46 抽到 scanevent 包）。
	// 之前每文件一次 IPC + 整个 RecoveredFile JSON (~200B)，100K 文件 = 100K
	// IPC + 20MB 序列化纯浪费（前端早就 200ms batch render）。
	// 新方案：积攒到 200 条 OR 100ms 触发一次 EventsEmit，payload 是
	// []*RecoveredFile（前端兼容单条/数组）。取消 / 完成时强制 flush 剩余。
	fileFoundBatcher *scanevent.FileFoundBatcher

	// Android backup 扫描 cancel（Batch 4）
	androidScanCancel context.CancelFunc

	// 移动端任务的 cancel functions（v2.5.1）
	// 一次每种 kind 只允许一个任务在跑，所以单字段够用
	mtpDumpCancel   context.CancelFunc // Android root 块级 dump
	mtpPullCancel   context.CancelFunc // ADB pull directory
	iosBackupCancel context.CancelFunc // libimobiledevice 备份触发
	ptpPullCancel   context.CancelFunc // gphoto2 相机 pull
	diskDumpCancel  context.CancelFunc // 整盘镜像 dump

	// v2.8.16: 关闭按钮二次确认。用户点 X 时 OnBeforeClose 拦截 → 发 app:closeRequested
	// 事件给前端 → 前端弹模态对话框（退出 / 最小化 / 取消）→ 前端调 ConfirmExit() 设
	// confirmedExit=true → 程序真正退出。
	confirmedExitMu sync.Mutex
	confirmedExit   bool
}

// NewApp 创建一个新的 App 实例
func NewApp() *App {
	return &App{}
}

// onBeforeClose 是 Wails 的关闭拦截 hook。返回 true 表示阻止关闭。
//
// v2.8.16 行为：
//   - 第一次点 X：返回 true 阻止退出 + 发 "app:closeRequested" 事件给前端
//   - 前端弹模态对话框 "退出 / 最小化 / 取消"
//   - 用户选"退出" → 前端调 ConfirmExit() 设 confirmedExit=true → 再调 wails.Quit()
//   - 用户选"最小化" → 前端调 MinimizeWindow()
//   - 用户选"取消" → 前端关闭弹窗，啥也不做
//
// 防止扫描跑到一半被误关，丢失几小时进度。
func (a *App) onBeforeClose(ctx context.Context) bool {
	a.confirmedExitMu.Lock()
	confirmed := a.confirmedExit
	a.confirmedExitMu.Unlock()
	if confirmed {
		return false // 用户已经显式确认退出，放行
	}
	// 通知前端弹确认对话框
	wailsRuntime.EventsEmit(ctx, "app:closeRequested")
	return true // 阻止关闭
}

// ConfirmExit 给前端调：用户在关闭确认对话框选了"退出应用"。
// 设标志位然后调 wails.Quit() 让 OnBeforeClose 放行。
func (a *App) ConfirmExit() {
	a.confirmedExitMu.Lock()
	a.confirmedExit = true
	a.confirmedExitMu.Unlock()
	wailsRuntime.Quit(a.ctx)
}

// MinimizeWindow 给前端调：用户在关闭确认对话框选了"最小化"。
func (a *App) MinimizeWindow() {
	wailsRuntime.WindowMinimise(a.ctx)
}

// startup 是 Wails 的 startup hook，在应用启动时调用
// emitScanHeartbeat 每 500ms 重发一次 "scan:progress"，使用 a.scanProgress 当前快照
// + 实时更新的 Elapsed。底层扫描器可能在某些阶段（如 NTFS 读 MFT entry 0、USN
// journal 慢扫、JPEG carver 长 seek）几秒不主动 emit 进度，前端就会卡在
// indeterminate 动画 + "0.0%"。heartbeat 让 UI 至少能看到时间在走、scan 还活着。
//
// 调用方：开扫前 `go a.emitScanHeartbeat(stopCh, startTime)`，
//
//	扫描 goroutine 结束后 `close(stopCh)`。
func (a *App) emitScanHeartbeat(stopCh <-chan struct{}, startTime time.Time) {
	ticker := time.NewTicker(500 * time.Millisecond)
	defer ticker.Stop()
	state := &heartbeatState{
		lastBytesScanned: 0,
		lastSampleTime:   startTime,
		lastSpeed:        0,
	}
	// 立刻发一次 —— 不等 500ms tick，让前端在用户点"开始扫描"后立刻跳出 ready 状态。
	// 没有这一发，brute-force 分区发现期间 (可能跑几秒到几分钟) 前端会卡在"即将开始 0.0%"。
	a.emitHeartbeatTick(startTime, state)
	for {
		select {
		case <-stopCh:
			return
		case <-ticker.C:
			if !a.emitHeartbeatTick(startTime, state) {
				return
			}
		}
	}
}

// mergeScanProgress 已抽到 internal/scanevent.MergeProgress（v2.8.46）。
// 这个名字保留是为了减小本次重构 diff 噪音；新代码直接用 scanevent.MergeProgress。
func mergeScanProgress(prev, incoming types.ScanProgress) types.ScanProgress {
	return scanevent.MergeProgress(prev, incoming)
}

// heartbeatState 心跳间复用的状态：用来从 BytesScanned 增量算 speed。
// 底层扫描器（如 brute-force partition discovery）只报字节数 + 总数，不算速度；
// 心跳每 500ms 看一次 BytesScanned 差，得到 bytes/sec。
type heartbeatState struct {
	lastBytesScanned int64
	lastSampleTime   time.Time
	lastSpeed        int64 // 缓存最近一次有效速度，避免 sample 间速度=0 闪烁

	// v2.8.49 慢盘检测：连续 N 个心跳速度都 < slowDriveBytesPerSec → 发 scan:slowDrive 事件
	// 让前端横幅推荐"先 dump 到内部 SSD .img 再扫"。
	// 用户场景：USB 3.0 128GB U 盘 49h 才扫 16%，平均 60 KB/s —— 这是
	// USB 桥接控制器 / 弱 flash / 坏块的硬件极限，不是软件算法问题。
	// 业界做法（PhotoRec / FTK Imager / R-Studio）：dd / ddrescue dump
	// 镜像后扫镜像，速度提升一个数量级。
	slowSampleCount   int  // 连续慢速心跳数
	slowDriveNotified bool // 已发过通知则不重复扰
}

// slowDriveBytesPerSec 是"慢盘"阈值。USB 3.0 理论 625 MB/s，正常 U 盘 100+ MB/s。
// 200 KB/s 都达不到说明遇到硬件瓶颈（控制器 / 坏块），软件优化已经无能为力。
const slowDriveBytesPerSec = 200 * 1024

// slowSamplesBeforeNotify 多少个连续慢速心跳才发通知。
// 心跳间隔 500ms × 120 = 60s，避免短暂卡顿误报。
const slowSamplesBeforeNotify = 120

// emitHeartbeatTick 单次心跳：返回 false 表示 scan 已结束，调用方应退出循环。
func (a *App) emitHeartbeatTick(startTime time.Time, state *heartbeatState) bool {
	a.scanSnapshotMu.Lock()
	p := a.scanProgress
	active := a.scanActive
	filesCount := len(a.scanFiles)
	a.scanSnapshotMu.Unlock()
	if !active {
		return false
	}
	// 实时 elapsed
	p.Elapsed = formatElapsedSeconds(time.Since(startTime).Seconds())
	// 还没收到任何真实进度报告 → 发个"初始化"占位让 UI 跳出 indeterminate 模式
	if p.Phase == "" {
		p.Phase = "init"
		p.CurrentFile = "正在初始化扫描…"
		p.Percent = 0.5
	}
	// FilesFound 用 a.scanFiles 长度兜底（OnFileFound 累计的，更稳）
	if filesCount > p.FilesFound {
		p.FilesFound = filesCount
	}
	// 如果底层没填 Speed，但 BytesScanned 在涨，自己算一个（500ms 滚动窗口）
	if p.Speed == 0 && p.BytesScanned > state.lastBytesScanned {
		dt := time.Since(state.lastSampleTime).Seconds()
		if dt > 0.1 { // 100ms 以下不可信
			delta := p.BytesScanned - state.lastBytesScanned
			state.lastSpeed = int64(float64(delta) / dt)
			state.lastBytesScanned = p.BytesScanned
			state.lastSampleTime = time.Now()
		}
		p.Speed = state.lastSpeed
	} else if p.Speed == 0 && state.lastSpeed > 0 {
		// 没新增字节但有缓存速度 —— 短暂的 IO 停顿，UI 显示最近一次而不是闪 0
		p.Speed = state.lastSpeed
	}

	// v2.8.49 慢盘检测：scan:slowDrive 事件触发前端横幅。
	// 进度有效 + 速度持续低 → 计数；偶尔恢复 → 清零。
	if p.BytesScanned > 0 && p.Phase != "init" {
		if p.Speed > 0 && p.Speed < slowDriveBytesPerSec {
			state.slowSampleCount++
			if state.slowSampleCount >= slowSamplesBeforeNotify && !state.slowDriveNotified {
				state.slowDriveNotified = true
				wailsRuntime.EventsEmit(a.ctx, "scan:slowDrive", map[string]any{
					"speedBytesPerSec":     p.Speed,
					"thresholdBytesPerSec": int64(slowDriveBytesPerSec),
					"hint": "盘速持续低于 200 KB/s。USB 3.0 桥接 / 坏盘 / 控制器限速属硬件极限，" +
						"软件已无法再加速。业界做法：用菜单 → 工具 → 整盘镜像 dump 把盘 dump 成 " +
						".img 文件存到内部 SSD，再扫描镜像 —— 速度通常快一个数量级。",
				})
			}
		} else if p.Speed >= slowDriveBytesPerSec {
			state.slowSampleCount = 0 // 恢复正常速度 → 重置计数（但不重发通知，避免反复打扰）
		}
	}

	wailsRuntime.EventsEmit(a.ctx, "scan:progress", p)
	return true
}

// formatElapsedSeconds 把秒数格式化为 "12s" / "3m45s" / "1h02m"
func formatElapsedSeconds(s float64) string {
	if s < 60 {
		return fmt.Sprintf("%ds", int(s))
	}
	if s < 3600 {
		m := int(s / 60)
		return fmt.Sprintf("%dm%02ds", m, int(s)-m*60)
	}
	h := int(s / 3600)
	return fmt.Sprintf("%dh%02dm", h, int((s-float64(h)*3600)/60))
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	a.engine = recovery.NewEngine()

	store, err := session.NewStore()
	if err != nil {
		appLogger.Warn("会话存储初始化失败（会话恢复将被禁用）", "err", err)
	} else {
		a.store = store
		appLogger.Info("会话存储就绪", "path", store.Path())
	}

	// 启动后台版本检查 + 静默自动更新（下载 + 下次启动自动替换）
	// 注意：故意不阻塞启动，不报错干扰用户
	go a.autoCheckForUpdate()

	appLogger.Info("应用启动完成", "version", updater.Version)
}

// GetAppVersion 返回当前二进制的版本号，前端 footer 展示用
func (a *App) GetAppVersion() string {
	return updater.Version
}

// QueryDiskHealth 给前端的"开始扫描前先看盘是不是要崩"的快捷接口。
// 走 smartctl（用户得装 smartmontools）；没装时返回 Available=false 给 UI 友好提示。
func (a *App) QueryDiskHealth(devicePath string) (*disk.SmartHealth, error) {
	ctx, cancel := context.WithTimeout(a.ctx, 10*time.Second)
	defer cancel()
	return disk.QuerySmart(ctx, devicePath)
}

// bindFileDrop 注册 OS-level 文件拖拽 → 前端事件 "files:dropped" 的桥。
// 在 main.go 的 OnDomReady 里调一次。
func (a *App) bindFileDrop(ctx context.Context) {
	// 把拖入的所有文件路径直接转发到前端；前端按需挑第一个 .img/.raw/.dd 触发镜像扫描
	wailsRuntime.OnFileDrop(ctx, func(x, y int, paths []string) {
		appLogger.Info("OS 文件拖入", "count", len(paths), "paths", paths)
		wailsRuntime.EventsEmit(ctx, "files:dropped", paths)
	})
}

// shutdown 是 Wails 的 shutdown hook，在应用关闭时调用
func (a *App) shutdown(ctx context.Context) {
	appLogger.Info("应用关闭中")

	// 如果扫描正在进行，最后再存一次，丢失窗口降到秒级
	a.flushSessionIfActive()

	if a.engine != nil {
		a.engine.Shutdown()
	}
	appLogger.Info("资源清理完成")
}

// ============================================================
// 基础查询
// ============================================================

// GetDrives 获取系统中所有可用的驱动器列表
func (a *App) GetDrives() ([]*types.DriveInfo, error) {
	appLogger.Info("获取驱动器列表")
	drives, err := disk.ListDrives()
	if err != nil {
		appLogger.Warn("获取驱动器列表失败", "err", err)
		return nil, fmt.Errorf("获取驱动器列表失败: %w", err)
	}

	for _, d := range drives {
		d.SizeHuman = types.FormatSize(d.Size)
	}

	appLogger.Info("驱动器枚举完成", "count", len(drives))
	return drives, nil
}

// GetFreeSpace 查询任意路径所在卷的剩余空间。
// 用于前端在用户选定输出目录后提示"够不够装下恢复结果"。
func (a *App) GetFreeSpace(path string) (disk.FreeSpace, error) {
	if path == "" {
		return disk.FreeSpace{}, fmt.Errorf("路径为空")
	}
	fs, err := disk.GetFreeSpace(path)
	if err != nil {
		appLogger.Warn("查询剩余空间失败", "path", path, "err", err)
		return disk.FreeSpace{}, err
	}
	return fs, nil
}

// IsAdmin 检查当前程序是否以管理员权限运行
func (a *App) IsAdmin() bool {
	if runtime.GOOS == "windows" {
		return isWindowsAdmin()
	}
	return isUnixRoot()
}

// Platform 返回当前运行平台，用于前端显示对应的提权指引。
func (a *App) Platform() string {
	return runtime.GOOS
}

// RequestAdminElevation 由用户在前端点击「立即授权提权」主动触发。
// 弹出原生系统管理员授权框（macOS Touch ID/密码、Windows UAC、Linux pkexec），
// 拉起已提权的新实例后平滑退出当前普通权限实例。
func (a *App) RequestAdminElevation() error {
	if a.IsAdmin() {
		return nil
	}
	relaunched, err := requestAdminElevation()
	if err != nil {
		return err
	}
	if relaunched {
		go func() {
			time.Sleep(250 * time.Millisecond)
			a.ConfirmExit()
		}()
	}
	return nil
}

// OpenDiskPermissionSettings 跳转到系统磁盘权限授权页。
// macOS 直接打开「系统设置 → 隐私与安全性 → 完全磁盘访问权限」。
func (a *App) OpenDiskPermissionSettings() error {
	return openDiskPermissionSettings()
}

// IsSystemDrive 给前端在用户选盘后查询：这个盘是不是系统盘？
// 用于警告用户"扫系统盘会让 OS 占用 IO 严重，系统可能假死"+ 提供继续选项。
//
// v2.8.20 加 —— 用户报"扫系统盘卡死整个系统"。
func (a *App) IsSystemDrive(drivePath string) bool {
	return disk.IsSystemDrive(drivePath)
}

// DeleteFile 删除一个文件 —— v2.8.17 用于"重复图片结果"页面让用户删除冗余副本。
//
// 安全检查：
//   - 必须绝对路径（拒绝相对路径，避免 cwd 注入）
//   - 必须是已存在的 regular file（不允许目录 / device / pipe）
//   - lstat 防止 symlink TOCTOU
//
// 返回 nil = 删除成功；error 含原因方便前端提示。
func (a *App) DeleteFile(path string) error {
	if path == "" {
		return fmt.Errorf("path 为空")
	}
	clean := filepath.Clean(path)
	if !filepath.IsAbs(clean) {
		return fmt.Errorf("必须绝对路径: %s", path)
	}
	st, err := os.Lstat(clean)
	if err != nil {
		return fmt.Errorf("文件不存在或无访问权限: %w", err)
	}
	if !st.Mode().IsRegular() {
		return fmt.Errorf("不是普通文件（拒绝删除目录/设备/管道）: %s", path)
	}
	// #nosec G304 G306 —— path 已经过 Clean + IsAbs + IsRegular 校验
	if err := os.Remove(clean); err != nil {
		return fmt.Errorf("删除失败: %w", err)
	}
	appLogger.Info("用户删除文件", "path", clean)
	return nil
}

// ShowInFolder 在系统文件管理器中定位到一个文件 —— v2.8.17。
// Windows: explorer /select,<path>
// macOS:   open -R <path>
// Linux:   xdg-open <dirname> （没有"选中"语义，只能打开父目录）
func (a *App) ShowInFolder(path string) error {
	if path == "" {
		return fmt.Errorf("path 为空")
	}
	clean := filepath.Clean(path)
	if !filepath.IsAbs(clean) {
		return fmt.Errorf("必须绝对路径")
	}
	if _, err := os.Stat(clean); err != nil {
		return fmt.Errorf("文件不存在: %w", err)
	}
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("explorer.exe", "/select,"+clean)
	case "darwin":
		cmd = exec.Command("open", "-R", clean)
	case "linux":
		cmd = exec.Command("xdg-open", filepath.Dir(clean))
	default:
		return fmt.Errorf("不支持的平台: %s", runtime.GOOS)
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("启动文件管理器失败: %w", err)
	}
	return nil
}

// ============================================================
// UI 辅助
// ============================================================

// SelectOutputDir 打开目录选择对话框，让用户选择恢复文件的输出目录
func (a *App) SelectOutputDir() (string, error) {
	dir, err := wailsRuntime.OpenDirectoryDialog(a.ctx, wailsRuntime.OpenDialogOptions{
		Title: "选择恢复文件保存位置",
	})
	if err != nil {
		appLogger.Warn("打开目录选择对话框失败", "err", err)
		return "", fmt.Errorf("打开目录选择对话框失败: %w", err)
	}
	return dir, nil
}

// SelectDirectory 通用目录选择对话框 —— 给 OCR / 图片查重 / 任何要选目录的功能用。
//
// title 参数让 caller 自定义对话框标题（例如 "选择要查重的目录" / "选择 OCR 搜索目录"）。
// 用户取消返回 ""（不算 error，调用方自己处理）。
//
// v2.8.17 加 —— 之前 OCR modal 调 SelectDirectory 但后端没这个方法，导致"选目录"按钮无反应。
func (a *App) SelectDirectory(title string) (string, error) {
	if title == "" {
		title = "选择目录"
	}
	dir, err := wailsRuntime.OpenDirectoryDialog(a.ctx, wailsRuntime.OpenDialogOptions{
		Title: title,
	})
	if err != nil {
		appLogger.Warn("打开目录选择对话框失败", "err", err, "title", title)
		return "", fmt.Errorf("打开目录选择对话框失败: %w", err)
	}
	return dir, nil
}

// SelectFile 通用文件选择对话框，给 NSRL 库 / 任意第三方 hash list / 镜像文件等用。
//
// title       对话框标题（"选择 NSRL hash 库" / "选择 .ab 备份"等）
// filterName  过滤器显示名（"NSRL hash 库" / "Android 备份"等）
// filterExt   过滤器扩展名（"*.txt" / "*.ab" / "*.txt;*.csv"）；为空则不限类型
//
// v2.8.29 加 —— 之前 NSRL / 部分工具要求用户手动粘贴绝对路径，没有系统文件选择器。
// Wails 已有 OpenFileDialog，只是没暴露给前端通用 IPC。
func (a *App) SelectFile(title, filterName, filterExt string) (string, error) {
	if title == "" {
		title = "选择文件"
	}
	opts := wailsRuntime.OpenDialogOptions{Title: title}
	if filterExt != "" {
		if filterName == "" {
			filterName = "文件"
		}
		opts.Filters = []wailsRuntime.FileFilter{
			{DisplayName: filterName, Pattern: filterExt},
			{DisplayName: "全部文件 (*.*)", Pattern: "*.*"},
		}
	}
	path, err := wailsRuntime.OpenFileDialog(a.ctx, opts)
	if err != nil {
		appLogger.Warn("打开文件选择对话框失败", "err", err, "title", title)
		return "", fmt.Errorf("打开文件选择对话框失败: %w", err)
	}
	return path, nil
}

// SelectImageSavePath 让用户选"把镜像保存到哪"的目标路径。
// 单独一个入口，默认 .img 后缀；后端自己不该猜路径。
func (a *App) SelectImageSavePath() (string, error) {
	path, err := wailsRuntime.SaveFileDialog(a.ctx, wailsRuntime.SaveDialogOptions{
		Title:           "保存镜像文件",
		DefaultFilename: "disk.img",
		Filters: []wailsRuntime.FileFilter{
			{DisplayName: "磁盘镜像 (*.img)", Pattern: "*.img"},
			{DisplayName: "原始 (*.dd / *.raw)", Pattern: "*.dd;*.raw"},
		},
	})
	if err != nil {
		return "", fmt.Errorf("打开保存对话框失败: %w", err)
	}
	return path, nil
}

// SelectImageFile 让用户选一个磁盘镜像文件（.img/.dd/.raw/.001 等）作为扫描源。
// 业界工作流：先用 ddrescue / HDDSuperClone / DMDE clone 把源盘整盘 dump 成镜像，
// 然后对镜像做扫描，源盘一旦 dump 完就不再动，是最安全的方式。
// 返回选中的文件路径；用户取消时返回空串、nil error。
func (a *App) SelectImageFile() (string, error) {
	path, err := wailsRuntime.OpenFileDialog(a.ctx, wailsRuntime.OpenDialogOptions{
		Title: "选择磁盘镜像文件",
		Filters: []wailsRuntime.FileFilter{
			{
				DisplayName: "磁盘镜像 (*.img, *.dd, *.raw, *.bin, *.001)",
				Pattern:     "*.img;*.dd;*.raw;*.bin;*.001",
			},
			{DisplayName: "全部文件 (*.*)", Pattern: "*.*"},
		},
	})
	if err != nil {
		appLogger.Warn("打开镜像文件选择对话框失败", "err", err)
		return "", fmt.Errorf("打开文件选择对话框失败: %w", err)
	}
	return path, nil
}

// OpenFolder 使用系统默认文件管理器打开指定文件夹
func (a *App) OpenFolder(path string) error {
	appLogger.Info("打开文件夹", "path", path)

	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("explorer", path)
	case "darwin":
		cmd = exec.Command("open", path)
	case "linux":
		cmd = exec.Command("xdg-open", path)
	default:
		return fmt.Errorf("不支持的操作系统: %s", runtime.GOOS)
	}

	if err := cmd.Start(); err != nil {
		appLogger.Warn("打开文件夹失败", "err", err)
		return fmt.Errorf("打开文件夹失败: %w", err)
	}

	return nil
}

// ensureFileFoundBatcher 懒构造批量器（首次 scan 用到时才建）。
// 用 emit closure 把 wails IPC 注入；scanevent 包不依赖 wails。
//
// v2.8.50: emit closure 同时做 wails IPC + session log append。
// v2.8.51: 关键修复 —— 把 emit 跑到独立 goroutine，避免 wails IPC
// 反压传到 collector。
//
// 用户场景: 200GB 漫画盘扫到 10K+ 文件后，前端 React 渲染 100K 行列表
// 慢，wails 内部 channel 满 → EventsEmit BLOCK → batcher.Add (in collector
// goroutine) BLOCK → matchCh 满 → workers BLOCK → chunkCh 满 → IO BLOCK。
// 表现：扫描速度 10 MB/s 衰减到 60 KB/s（170× 下降）。
//
// Fix: emit 走容量 64 batch 的 buffered channel + 单独 emitter goroutine。
// channel 不满 → collector 零等待。channel 满 → 退化到同步 emit（罕见，
// 此时确实是 frontend 来不及处理，至少不丢数据）。
// session log append 同样挪入 emitter goroutine，避免文件 IO 卡 collector。
func (a *App) ensureFileFoundBatcher() *scanevent.FileFoundBatcher {
	if a.fileFoundBatcher == nil {
		// 容量 64 个批次 (~12K 文件 inflight buffer)，足够吸收前端短期渲染卡顿。
		emitCh := make(chan []*types.RecoveredFile, 64)
		go a.runFileFoundEmitter(emitCh)
		a.fileFoundBatcher = scanevent.NewFileFoundBatcher(func(batch []*types.RecoveredFile) {
			select {
			case emitCh <- batch:
				// 入队成功 → collector 立刻返回
			default:
				// channel 满了 (前端慢到 12K 文件都没消化)：退化到同步 emit
				// 这是兜底，不能丢数据。同步 emit 会阻塞 collector 但至少
				// 保证 IPC 顺序 + 不丢文件。
				a.directEmitBatch(batch)
			}
		})
	}
	return a.fileFoundBatcher
}

// runFileFoundEmitter 后台 goroutine 顺序消费 emit channel。
// scan 完成时 channel 自然 drain（FileFoundBatcher.Flush 后调用方等待），
// 进程退出时让 GC 收 (goroutine 漏一个不影响行为)。
func (a *App) runFileFoundEmitter(ch <-chan []*types.RecoveredFile) {
	for batch := range ch {
		a.directEmitBatch(batch)
	}
}

// directEmitBatch 真正调 wails IPC + session 持久化，可能阻塞。
// 同步路径（队列满）和 emitter goroutine（正常路径）共用。
func (a *App) directEmitBatch(batch []*types.RecoveredFile) {
	wailsRuntime.EventsEmit(a.ctx, "scan:fileFound", batch)
	if a.store != nil {
		if err := a.store.AppendFiles(batch); err != nil {
			appLogger.Warn("追加 session log 失败（不影响扫描）", "err", err)
		}
	}
}

// emitFileFoundBatched 是 scan:fileFound 的批量入口。所有扫描代码不再直接
// EventsEmit("scan:fileFound", f)，统一走这个 helper。委托给 scanevent.FileFoundBatcher。
func (a *App) emitFileFoundBatched(f *types.RecoveredFile) {
	a.ensureFileFoundBatcher().Add(f)
}

// emitScanCompleted / emitScanError 是 scan 结束事件的包装，保证 fileFound
// 批量队列在结束前 flush 干净（否则用户最后几十条文件看不到）。所有 scan
// 结束的代码统一走这俩 helper，不再直接 EventsEmit。
func (a *App) emitScanCompleted(result any) {
	a.ensureFileFoundBatcher().Flush()
	wailsRuntime.EventsEmit(a.ctx, "scan:completed", result)
}

func (a *App) emitScanError(errMsg string) {
	a.ensureFileFoundBatcher().Flush()
	wailsRuntime.EventsEmit(a.ctx, "scan:error", errMsg)
}
