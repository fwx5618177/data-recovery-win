package appcore

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	wailsRuntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"data-recovery/internal/android"
	"data-recovery/internal/backup"
	"data-recovery/internal/ios"
	"data-recovery/internal/mtp"
	"data-recovery/internal/recovery"
	"data-recovery/internal/types"
)

// ====================================================================
// iOS 本地备份（Batch 3）
// ====================================================================

// DiscoverIOSBackups 列出本机 MobileSync/Backup 下的所有 iOS 备份。
// UI 展示让用户挑一个；加密的会在前端看到锁标和"需要密码"提示。
func (a *App) DiscoverIOSBackups() ([]recovery.IOSBackupInfo, error) {
	return a.engine.DiscoverIOSBackups()
}

// StartIOSBackupScan 后台扫描指定备份目录。
//
//	password == "":  对未加密备份直接扫；对加密备份立即发 scan:error "encrypted"，前端弹密码框。
//	password 非空:   对加密备份做 keybag unlock + Manifest.db 解密 + 文件 enumerate。
//
// 与盘扫描复用同一套 scan:progress / scan:fileFound / scan:completed 事件。
func (a *App) StartIOSBackupScan(backupPath, password string) error {
	a.mu.Lock()
	if a.engine.IsScanning() {
		a.mu.Unlock()
		return fmt.Errorf("已有扫描任务正在进行")
	}
	a.mu.Unlock()

	go func() {
		ctx, cancel := context.WithCancel(context.Background())
		a.mu.Lock()
		a.iosScanCancel = cancel
		a.mu.Unlock()
		defer cancel()

		_, err := a.engine.ScanIOSBackup(
			ctx,
			backupPath, password,
			func(p types.ScanProgress) {
				wailsRuntime.EventsEmit(a.ctx, "scan:progress", p)
			},
			func(f *types.RecoveredFile) {
				a.emitFileFoundBatched(f)
			},
		)
		if err != nil {
			// 加密但没给密码：发一个专用 event 让 UI 弹密码框
			if err == ios.ErrEncrypted {
				wailsRuntime.EventsEmit(a.ctx, "ios:passwordRequired", backupPath)
				return
			}
			appLogger.Warn("iOS 备份扫描出错", "err", err)
			a.emitScanError(err.Error())
			return
		}
		a.emitScanCompleted(a.engine.Results())
	}()
	return nil
}

// StopIOSBackupScan 取消正在进行的 iOS 备份扫描。
func (a *App) StopIOSBackupScan() {
	a.mu.Lock()
	c := a.iosScanCancel
	a.iosScanCancel = nil
	a.mu.Unlock()
	if c != nil {
		c()
	}
}

// ====================================================================
// Android `.ab` 备份（Batch 4）
// ====================================================================

// SelectAndroidBackup 让用户选一个 .ab 文件。
func (a *App) SelectAndroidBackup() (string, error) {
	dir, err := wailsRuntime.OpenFileDialog(a.ctx, wailsRuntime.OpenDialogOptions{
		Title: "选择 Android 备份 (.ab) 文件",
		Filters: []wailsRuntime.FileFilter{
			{DisplayName: "Android Backup", Pattern: "*.ab"},
		},
	})
	if err != nil {
		return "", err
	}
	return dir, nil
}

// InspectAndroidBackup 仅读 .ab 头部判断是否加密，UI 据此决定是否弹密码框。
func (a *App) InspectAndroidBackup(path string) (*recovery.AndroidBackupInfo, error) {
	return a.engine.InspectAndroidBackup(path)
}

// StartAndroidBackupScan 后台扫描 .ab 备份。事件流和盘扫描共用。
//
//	password == ""        非加密：正常扫；加密：发 android:passwordRequired
//	password 非空         加密：解锁后扫
func (a *App) StartAndroidBackupScan(backupPath, password string) error {
	a.mu.Lock()
	if a.engine.IsScanning() {
		a.mu.Unlock()
		return fmt.Errorf("已有扫描任务正在进行")
	}
	a.mu.Unlock()

	go func() {
		ctx, cancel := context.WithCancel(context.Background())
		a.mu.Lock()
		a.androidScanCancel = cancel
		a.mu.Unlock()
		defer cancel()

		_, err := a.engine.ScanAndroidBackup(
			ctx,
			backupPath, password,
			func(p types.ScanProgress) {
				wailsRuntime.EventsEmit(a.ctx, "scan:progress", p)
			},
			func(f *types.RecoveredFile) {
				a.emitFileFoundBatched(f)
			},
		)
		if err != nil {
			if errors.Is(err, android.ErrEncrypted) {
				wailsRuntime.EventsEmit(a.ctx, "android:passwordRequired", backupPath)
				return
			}
			appLogger.Warn("Android 备份扫描出错", "err", err)
			a.emitScanError(err.Error())
			return
		}
		a.emitScanCompleted(a.engine.Results())
	}()
	return nil
}

// StopAndroidBackupScan 取消正在进行的 Android 备份扫描。
func (a *App) StopAndroidBackupScan() {
	a.mu.Lock()
	c := a.androidScanCancel
	a.androidScanCancel = nil
	a.mu.Unlock()
	if c != nil {
		c()
	}
}

// ====================================================================
// 云端备份本地发现（iCloud/OneDrive/Google Drive/Dropbox 同步文件夹扫描）
// ====================================================================

// CloudBackupFinding 给前端的发现结果（Provider 字符串化让 JSON 友好）
type CloudBackupFinding struct {
	Provider    string `json:"provider"`    // "iCloud" / "OneDrive" / ...
	Kind        string `json:"kind"`        // "iOS-MobileSync" / "Android-AB"
	Path        string `json:"path"`        // 备份绝对路径
	SizeBytes   int64  `json:"sizeBytes"`   //
	CloudRoot   string `json:"cloudRoot"`   // 它所在的同步根（"它在你 OneDrive 里"）
	Description string `json:"description"` //
}

// CloudSyncRootInfo 给前端的同步根列表项
type CloudSyncRootInfo struct {
	Provider string `json:"provider"`
	Path     string `json:"path"`
	Reason   string `json:"reason"`
}

// DiscoverCloudSyncRoots 列出本机所有云同步根（仅返回真实存在的目录）
func (a *App) DiscoverCloudSyncRoots() []CloudSyncRootInfo {
	roots := backup.DiscoverCloudSyncRoots()
	out := make([]CloudSyncRootInfo, 0, len(roots))
	for _, r := range roots {
		out = append(out, CloudSyncRootInfo{
			Provider: string(r.Provider), Path: r.Path, Reason: r.Reason,
		})
	}
	return out
}

// ScanCloudForBackups 扫所有云同步根找其中的 iOS/Android 备份文件
//
// 这是"零网络"哲学：不调任何云 API，只扫已经被同步客户端拉到本地的副本。
func (a *App) ScanCloudForBackups() []CloudBackupFinding {
	roots := backup.DiscoverCloudSyncRoots()
	hits := backup.FindBackupsInCloudRoots(roots, 5)
	out := make([]CloudBackupFinding, 0, len(hits))
	for _, h := range hits {
		out = append(out, CloudBackupFinding{
			Provider: string(h.Provider), Kind: h.BackupKind,
			Path: h.Path, SizeBytes: h.SizeBytes,
			CloudRoot: h.CloudRoot, Description: h.Description,
		})
	}
	return out
}

// ====================================================================
// MTP / 手机直连（Batch 8）
// ====================================================================

// MTPDeviceInfo 是给前端的简化 Android device 描述
type MTPDeviceInfo struct {
	Serial  string `json:"serial"`
	State   string `json:"state"`
	Model   string `json:"model"`
	Product string `json:"product"`
}

// MTPStatus 给前端用来判断是否能用 MTP 功能
type MTPStatus struct {
	Available  bool   `json:"available"`
	Version    string `json:"version,omitempty"`
	InstallURL string `json:"installURL,omitempty"`
}

// MTPCheck 返回当前环境的 MTP 直连可用性。前端 WelcomePage 启动时调一次，
// 决定是否显示"手机直连"入口。
func (a *App) MTPCheck() MTPStatus {
	if !mtp.AdbAvailable() {
		return MTPStatus{
			Available:  false,
			InstallURL: "https://developer.android.com/tools/releases/platform-tools",
		}
	}
	ctx, cancel := context.WithTimeout(a.ctx, 5*time.Second)
	defer cancel()
	return MTPStatus{
		Available: true,
		Version:   mtp.AdbVersion(ctx),
	}
}

// InstallADBViaWinget 调 winget 装 Google Platform Tools (含 adb)。
//
// v2.8.53: 业界做法 —— Windows 用户大概率装了 winget (Win10 1809+ 默认带，
// Win11 一定有)，让它装 adb 比让用户手动下 zip 解压加 PATH 高效太多。
// winget 自带 PATH 配置，装完直接能用，不需要重启工具。
//
// 失败场景：
//   - 非 Windows 系统 → 报错（前端按 OS 决定是否显示按钮）
//   - winget 未装（Win10 < 1809）→ 报错，引导手动安装
//   - winget 装 ADB 时本身失败（无网 / UAC 拒绝）→ 返 stderr
//
// 装完后调用方应再调 MTPCheck() 确认 adb 真就位。
func (a *App) InstallADBViaWinget() error {
	if runtime.GOOS != "windows" {
		return fmt.Errorf("winget 只在 Windows 可用；当前 OS: %s（建议手动装 adb）", runtime.GOOS)
	}
	ctx, cancel := context.WithTimeout(a.ctx, 5*time.Minute)
	defer cancel()
	// --accept-package-agreements / --accept-source-agreements 跳过交互
	// --silent 不弹 winget 的 UI 进度条（我们的 toast 已经告诉用户在装）
	cmd := exec.CommandContext(ctx, "winget", "install",
		"--id", "Google.PlatformTools",
		"--source", "winget",
		"--accept-package-agreements",
		"--accept-source-agreements",
		"--silent",
	)
	out, err := cmd.CombinedOutput()
	if err != nil {
		// stderr 经常含 GBK 编码的中文 winget 报错，原样回传让用户能看
		return fmt.Errorf("winget 装 adb 失败: %v\n%s", err, strings.TrimSpace(string(out)))
	}
	appLogger.Info("winget 安装 adb 成功", "output", strings.TrimSpace(string(out)))
	return nil
}

// MTPListDevices 列出当前插着的 Android 设备（adb 可见的）。
// 没装 adb 时返回友好错误，前端据此引导用户。
func (a *App) MTPListDevices() ([]MTPDeviceInfo, error) {
	ctx, cancel := context.WithTimeout(a.ctx, 5*time.Second)
	defer cancel()
	devs, err := mtp.ListDevices(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]MTPDeviceInfo, 0, len(devs))
	for _, d := range devs {
		out = append(out, MTPDeviceInfo{
			Serial:  d.Serial,
			State:   d.State,
			Model:   d.Model,
			Product: d.Product,
		})
	}
	return out, nil
}

// MTPPullDirectoryAndScan 把手机端 srcPath（如 "/sdcard/DCIM"）整个目录拉到本地
// destDir，然后跑一次"扫描本地目录"——上层文件系统扫描器对普通目录原生支持，
// 不需要懂 MTP。
//
// 设计选择：先 pull 后 scan 而不是流式扫描，因为：
//  1. adb pull 有官方进度，用户能看到拉了多少
//  2. 拉完一份本地副本后扫描是只读的；万一手机断开也不丢已拉部分
//  3. 拉到本地后用户可以反复扫不同 mode（fast / full / deep）
func (a *App) MTPPullDirectoryAndScan(serial, srcPath, destDir, mode string) error {
	if serial == "" || srcPath == "" || destDir == "" {
		return fmt.Errorf("serial / srcPath / destDir 不能为空")
	}
	if mode == "" {
		mode = string(types.ScanFull)
	}

	a.mu.Lock()
	if a.engine.IsScanning() {
		a.mu.Unlock()
		return fmt.Errorf("已有扫描任务正在执行，请先停止当前扫描")
	}
	a.mu.Unlock()

	ctx, cancel := context.WithCancel(a.ctx)
	a.mu.Lock()
	a.mtpPullCancel = cancel
	a.mu.Unlock()

	go func() {
		defer func() {
			cancel()
			a.mu.Lock()
			a.mtpPullCancel = nil
			a.mu.Unlock()
		}()
		wailsRuntime.EventsEmit(a.ctx, "mtp:pullStarted", map[string]string{
			"serial": serial, "src": srcPath, "dest": destDir,
		})
		appLogger.Info("MTP pull 开始", "serial", serial, "src", srcPath, "dest", destDir)

		if err := mtp.PullDirectory(ctx, serial, srcPath, destDir); err != nil {
			appLogger.Warn("MTP pull 失败", "err", err)
			wailsRuntime.EventsEmit(a.ctx, "mtp:pullError", err.Error())
			return
		}
		wailsRuntime.EventsEmit(a.ctx, "mtp:pullCompleted", destDir)
		appLogger.Info("MTP pull 完成，枚举本地副本作为扫描结果", "path", destDir)

		// v2.8.53 修复：之前 StartScan(destDir, mode) 把目录当 disk image 传给
		// disk reader → "镜像路径是目录，不是文件" 错误 → 用户报"扫描结果为 0"。
		// ADB pull 已经是文件级别拷贝（手机文件系统内容直接落到本地），不需要再
		// 跑 carver 雕刻。直接遍历目录把每个文件 emit 成 RecoveredFile 即可，
		// 用户可以挑选后用普通 recovery 流程 cp 到输出目录。
		if err := a.enumerateLocalAsRecovered(destDir, "adb-pull", mode); err != nil {
			a.emitScanError(err.Error())
		}
	}()
	return nil
}

// enumerateLocalAsRecovered 把本地目录的文件列举成 RecoveredFile 流，
// 走标准 scan:fileFound / scan:completed 事件。适用 ADB pull / 文件夹拖入
// 等"已经在本地"的来源 —— 跳过 carver 雕刻，让用户直接挑文件恢复（cp 到输出目录）。
//
// v2.8.54: 把 dir 注册到 engine.SetLocalSource，让 ValidateRecoveryTarget
// 知道有数据源（之前 ADB pull 后用户点恢复会卡在"尚未执行扫描"错误）。
//
// 调用方负责确保 dir 存在 + 已经持有 scanActive=true。
func (a *App) enumerateLocalAsRecovered(dir, source, mode string) error {
	a.scanSnapshotMu.Lock()
	a.scanFiles = nil
	a.scanProgress = types.ScanProgress{Phase: "enumerating"}
	a.scanActive = true
	a.scanSnapshotMu.Unlock()
	a.mu.Lock()
	a.currentDrive = types.DriveInfo{Path: dir, Name: filepath.Base(dir)}
	a.currentMode = mode
	a.mu.Unlock()
	// v2.8.54: 让 ValidateRecoveryTarget 知道 source 是本地目录
	a.engine.SetLocalSource(dir)

	defer func() {
		a.scanSnapshotMu.Lock()
		a.scanActive = false
		a.scanSnapshotMu.Unlock()
	}()

	var count int
	err := filepath.Walk(dir, func(p string, info os.FileInfo, walkErr error) error {
		if walkErr != nil || info == nil || info.IsDir() {
			return nil
		}
		count++
		ext := strings.TrimPrefix(strings.ToLower(filepath.Ext(p)), ".")
		f := &types.RecoveredFile{
			ID:           fmt.Sprintf("%s_%d", source, count),
			Source:       source,
			FileName:     info.Name(),
			Extension:    ext,
			Size:         info.Size(),
			SizeHuman:    types.FormatSize(info.Size()),
			OriginalPath: p,
			Confidence:   1.0,
			IsValid:      true,
			Description:  "本地副本（" + source + " 拉取）",
		}
		a.scanSnapshotMu.Lock()
		a.scanFiles = append(a.scanFiles, f)
		a.scanSnapshotMu.Unlock()
		a.emitFileFoundBatched(f)
		return nil
	})
	if err != nil {
		return fmt.Errorf("枚举本地目录失败: %w", err)
	}

	result := &types.ScanResult{
		Duration:     0,
		TotalScanned: 0,
		Stats:        map[string]int{source: count},
	}
	a.emitScanCompleted(result)
	return nil
}

// CancelMTPPull 取消进行中的 ADB pull 任务。
// 如果当前没有 pull 在跑，返回 nil（幂等）。
func (a *App) CancelMTPPull() error {
	a.mu.Lock()
	c := a.mtpPullCancel
	a.mu.Unlock()
	if c == nil {
		return nil
	}
	c()
	appLogger.Info("用户取消 MTP pull")
	return nil
}

// ====================================================================
// 手机块级直读 + PTP + iOS 直连
// ====================================================================

// AndroidPartitionInfo 给前端的分区描述
type AndroidPartitionInfo struct {
	Name      string `json:"name"`      // userdata / system / boot ...
	BlockNode string `json:"blockNode"` // /dev/block/mmcblk0pX
	SizeBytes int64  `json:"sizeBytes"`
}

// AndroidIsRooted 测设备是否 root（用于决定是否显示"块级 dump"按钮）
func (a *App) AndroidIsRooted(serial string) (bool, error) {
	ctx, cancel := context.WithTimeout(a.ctx, 5*time.Second)
	defer cancel()
	return mtp.IsRooted(ctx, serial)
}

// AndroidListPartitions 列 root 设备 /dev/block/by-name/ 下的分区。
// 用户挑一个（一般是 userdata），然后 AndroidDumpPartitionAndScan 拿物理镜像。
func (a *App) AndroidListPartitions(serial string) ([]AndroidPartitionInfo, error) {
	ctx, cancel := context.WithTimeout(a.ctx, 30*time.Second)
	defer cancel()
	parts, err := mtp.ListPartitions(ctx, serial)
	if err != nil {
		return nil, err
	}
	out := make([]AndroidPartitionInfo, 0, len(parts))
	for _, p := range parts {
		out = append(out, AndroidPartitionInfo{
			Name: p.Name, BlockNode: p.BlockNode, SizeBytes: p.SizeBytes,
		})
	}
	return out, nil
}

// AndroidDumpPartitionAndScan dd 一个分区到本地 .img，然后扫这个 image。
// 长操作（128GB ~ 50 分钟），UI 应监听 mtp:dumpProgress 事件显示百分比。
func (a *App) AndroidDumpPartitionAndScan(serial, blockNode, outImgPath, mode string) error {
	if serial == "" || blockNode == "" || outImgPath == "" {
		return fmt.Errorf("serial/blockNode/outImgPath 不能为空")
	}
	if mode == "" {
		mode = string(types.ScanFull)
	}
	a.mu.Lock()
	if a.engine.IsScanning() {
		a.mu.Unlock()
		return fmt.Errorf("已有扫描任务正在进行")
	}
	a.mu.Unlock()

	ctx, cancel := context.WithCancel(a.ctx)
	a.mu.Lock()
	a.mtpDumpCancel = cancel
	a.mu.Unlock()
	go func() {
		defer func() {
			cancel()
			a.mu.Lock()
			a.mtpDumpCancel = nil
			a.mu.Unlock()
		}()
		wailsRuntime.EventsEmit(a.ctx, "mtp:dumpStarted", map[string]string{
			"serial": serial, "block": blockNode, "out": outImgPath,
		})
		written, err := mtp.DumpPartition(ctx, serial, blockNode, outImgPath, func(w int64) {
			wailsRuntime.EventsEmit(a.ctx, "mtp:dumpProgress", w)
		})
		if err != nil {
			appLogger.Warn("Android 块级 dump 失败", "err", err, "written", written)
			wailsRuntime.EventsEmit(a.ctx, "mtp:dumpError", err.Error())
			return
		}
		wailsRuntime.EventsEmit(a.ctx, "mtp:dumpCompleted", map[string]any{
			"path": outImgPath, "bytes": written,
		})
		appLogger.Info("Android 块级 dump 完成，开始扫 image", "path", outImgPath, "bytes", written)
		// dump 完成后扫这个 image 文件 — Engine.StartScan 对 .img 原生支持
		if err := a.StartScan(outImgPath, mode); err != nil {
			a.emitScanError(err.Error())
		}
	}()
	return nil
}

// CancelAndroidDump 取消进行中的 Android 块级 dump。
// adb shell dd 进程会被 ctx 取消（exec.CommandContext 自动 SIGKILL 子进程）。
func (a *App) CancelAndroidDump() error {
	a.mu.Lock()
	c := a.mtpDumpCancel
	a.mu.Unlock()
	if c == nil {
		return nil
	}
	c()
	appLogger.Info("用户取消 Android 块级 dump")
	return nil
}

// PTPStatus 给前端的 gphoto2 可用性
type PTPStatus struct {
	Available bool   `json:"available"`
	Version   string `json:"version,omitempty"`
}

// PTPCheck 检测 gphoto2 装没装
func (a *App) PTPCheck() PTPStatus {
	if !mtp.Gphoto2Available() {
		return PTPStatus{Available: false}
	}
	ctx, cancel := context.WithTimeout(a.ctx, 5*time.Second)
	defer cancel()
	return PTPStatus{Available: true, Version: mtp.Gphoto2Version(ctx)}
}

// PTPDeviceInfo 给前端的相机/PTP 设备描述
type PTPDeviceInfo struct {
	Model string `json:"model"`
	Port  string `json:"port"`
}

// PTPListDevices 列 gphoto2 自动发现的相机
func (a *App) PTPListDevices() ([]PTPDeviceInfo, error) {
	ctx, cancel := context.WithTimeout(a.ctx, 10*time.Second)
	defer cancel()
	devs, err := mtp.ListPTPDevices(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]PTPDeviceInfo, 0, len(devs))
	for _, d := range devs {
		out = append(out, PTPDeviceInfo{Model: d.Model, Port: d.Port})
	}
	return out, nil
}

// PTPPullAllAndScan 把相机所有照片拉到本地 destDir，然后扫
func (a *App) PTPPullAllAndScan(port, destDir, mode string) error {
	if port == "" || destDir == "" {
		return fmt.Errorf("port/destDir 不能为空")
	}
	if mode == "" {
		mode = string(types.ScanFull)
	}
	ctx, cancel := context.WithCancel(a.ctx)
	a.mu.Lock()
	a.ptpPullCancel = cancel
	a.mu.Unlock()
	go func() {
		defer func() {
			cancel()
			a.mu.Lock()
			a.ptpPullCancel = nil
			a.mu.Unlock()
		}()
		wailsRuntime.EventsEmit(a.ctx, "ptp:pullStarted", port)
		if err := mtp.PullPTPAll(ctx, port, destDir); err != nil {
			wailsRuntime.EventsEmit(a.ctx, "ptp:pullError", err.Error())
			return
		}
		wailsRuntime.EventsEmit(a.ctx, "ptp:pullCompleted", destDir)
		_ = a.StartScan(destDir, mode)
	}()
	return nil
}

// CancelPTPPull 取消进行中的 PTP/gphoto2 相机 pull 任务。
func (a *App) CancelPTPPull() error {
	a.mu.Lock()
	c := a.ptpPullCancel
	a.mu.Unlock()
	if c == nil {
		return nil
	}
	c()
	appLogger.Info("用户取消 PTP pull")
	return nil
}

// IOSDirectStatus libimobiledevice 装没装
type IOSDirectStatus struct {
	Available bool `json:"available"`
}

// IOSDirectCheck 检测 idevice_id 是否在
func (a *App) IOSDirectCheck() IOSDirectStatus {
	return IOSDirectStatus{Available: mtp.LibIMobileDeviceAvailable()}
}

// IOSDeviceInfo 给前端的 iOS 设备
type IOSDeviceInfo struct {
	UDID    string `json:"udid"`
	Model   string `json:"model"`
	Name    string `json:"name"`
	IOSVer  string `json:"iosVer"`
	Trusted bool   `json:"trusted"`
}

// IOSListDevices 列 idevice_id -l
func (a *App) IOSListDevices() ([]IOSDeviceInfo, error) {
	ctx, cancel := context.WithTimeout(a.ctx, 10*time.Second)
	defer cancel()
	devs, err := mtp.ListIOSDevices(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]IOSDeviceInfo, 0, len(devs))
	for _, d := range devs {
		out = append(out, IOSDeviceInfo{
			UDID: d.UDID, Model: d.Model, Name: d.Name,
			IOSVer: d.IOSVer, Trusted: d.Trusted,
		})
	}
	return out, nil
}

// IOSPair 触发 idevicepair pair（用户要在 iPhone 屏幕上点"信任"）
func (a *App) IOSPair(udid string) error {
	ctx, cancel := context.WithTimeout(a.ctx, 60*time.Second)
	defer cancel()
	return mtp.PairIOSDevice(ctx, udid)
}

// IOSTriggerBackupAndScan 触发系统级 iOS 备份到 destDir，然后用 ScanIOSBackup 扫
//
// 长操作（>30GB 数据可能 30 分钟）。UI 监听 ios:backupProgress / ios:backupCompleted。
func (a *App) IOSTriggerBackupAndScan(udid, destDir, password string) error {
	if udid == "" || destDir == "" {
		return fmt.Errorf("udid/destDir 不能为空")
	}
	ctx, cancel := context.WithCancel(a.ctx)
	a.mu.Lock()
	a.iosBackupCancel = cancel
	a.mu.Unlock()
	go func() {
		defer func() {
			cancel()
			a.mu.Lock()
			a.iosBackupCancel = nil
			a.mu.Unlock()
		}()
		wailsRuntime.EventsEmit(a.ctx, "ios:backupStarted", udid)
		if err := mtp.TriggerIOSBackup(ctx, udid, destDir); err != nil {
			wailsRuntime.EventsEmit(a.ctx, "ios:backupError", err.Error())
			return
		}
		wailsRuntime.EventsEmit(a.ctx, "ios:backupCompleted", destDir)
		// 备份完成 → 扫这个目录（idevicebackup2 写到 destDir/<UDID>/）
		// StartIOSBackupScan 会找 Manifest.plist 自动定位 backup root
		_ = a.StartIOSBackupScan(destDir, password)
	}()
	return nil
}

// CancelIOSBackup 取消进行中的 iOS 备份触发任务。
// idevicebackup2 子进程会被 ctx 取消（exec.CommandContext SIGKILL）。
// 注意：iOS 端可能仍在准备备份；下次接 USB 时 iPhone 会显示"未完成的备份"。
func (a *App) CancelIOSBackup() error {
	a.mu.Lock()
	c := a.iosBackupCancel
	a.mu.Unlock()
	if c == nil {
		return nil
	}
	c()
	appLogger.Info("用户取消 iOS 备份")
	return nil
}
