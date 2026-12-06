package appcore

import (
	"context"
	"fmt"
	"strings"
	"time"

	wailsRuntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"data-recovery/internal/apfs"
	"data-recovery/internal/bitlocker"
	"data-recovery/internal/disk"
	"data-recovery/internal/gpt"
	"data-recovery/internal/hfsplus"
	"data-recovery/internal/luks"
	"data-recovery/internal/raid"
	"data-recovery/internal/recovery"
	"data-recovery/internal/refs"
	"data-recovery/internal/sed"
	"data-recovery/internal/types"
	"data-recovery/internal/veracrypt"
	"data-recovery/internal/volmgr"
	"data-recovery/internal/vss"
)

// EncryptedVolumeInfo 是 ScanEncryptedVolumes 给前端的统一报告类型。
// BitLocker / FileVault 都是"加密但本工具不能解密"的同一类问题，UI 用同一区块展示。
type EncryptedVolumeInfo struct {
	DrivePath string `json:"drivePath"` // 来源磁盘路径
	Kind      string `json:"kind"`      // "bitlocker" / "filevault" / "apfs-volume"
	Offset    int64  `json:"offset"`
	Name      string `json:"name"` // 卷名（APFS 有；BitLocker 无）
	UUID      string `json:"uuid"`
	Encrypted bool   `json:"encrypted"`
	Note      string `json:"note"` // 给用户的引导（去 dislocker / 用专门工具等）
}

// UnlockBitLockerAndScan 用 recovery key 解锁 BitLocker 卷，然后启动一次完整扫描。
//
// 这是 Phase 2 完整链 IPC 的对外入口：
//
//	recovery key → VMK → FVEK → DecryptingReader → engine.ScanWithReader → NTFS/carver
//
// 调用前 UI 应显示"正在派生密钥…"，因为 StretchKey 1M 次 SHA-256 在普通 CPU ~1-2s。
// 前端事件流和普通扫描一致：bitlocker:keyDeriving / bitlocker:unlocked / scan:progress /
// scan:fileFound / scan:completed / scan:error。
func (a *App) UnlockBitLockerAndScan(drivePath, volumeOffsetHex, recoveryKey, mode string) error {
	if drivePath == "" || recoveryKey == "" {
		return fmt.Errorf("drivePath / recovery key 不能为空")
	}
	if mode == "" {
		mode = string(types.ScanFull)
	}

	// BitLocker 卷必然在物理盘 / 卷设备上，读 \\.\PhysicalDriveN 等原始设备
	// 一定要管理员权限。提前告诉用户比让他们看 "Access is denied" 友好。
	if !a.IsAdmin() {
		return fmt.Errorf("需要管理员 / root 权限才能读原始磁盘设备解锁 BitLocker；请以管理员身份重启本工具")
	}

	a.mu.Lock()
	if a.engine.IsScanning() {
		a.mu.Unlock()
		return fmt.Errorf("已有扫描任务正在执行，请先停止当前扫描")
	}
	a.mu.Unlock()

	// 解析卷偏移（十六进制；通常 "0" 即整盘起点）
	var volumeOffset int64
	if _, err := fmt.Sscanf(volumeOffsetHex, "%x", &volumeOffset); err != nil {
		return fmt.Errorf("volumeOffset 解析失败: %w", err)
	}

	underlying := disk.NewReader(drivePath)
	if err := underlying.Open(); err != nil {
		return fmt.Errorf("打开磁盘失败: %w", err)
	}

	// 检测 BitLocker 卷头（拿 metadata block 偏移）
	bvolume, err := bitlocker.Detect(underlying, volumeOffset)
	if err != nil {
		underlying.Close()
		return fmt.Errorf("BitLocker 检测失败: %w", err)
	}
	if bvolume == nil {
		underlying.Close()
		return fmt.Errorf("此偏移位置不是 BitLocker 卷")
	}

	appLogger.Info("BitLocker 解锁开始", "drive", drivePath, "offset", volumeOffset)

	progressCb := func(done, total uint64) {
		wailsRuntime.EventsEmit(a.ctx, "bitlocker:keyDeriving", map[string]uint64{
			"done":  done,
			"total": total,
		})
	}

	result, err := bitlocker.UnlockBitLockerVolumeWithRecoveryKey(underlying, bvolume, recoveryKey, progressCb)
	if err != nil {
		underlying.Close()
		appLogger.Warn("BitLocker 解锁失败", "err", err)
		return fmt.Errorf("解锁失败: %w", err)
	}

	appLogger.Info("BitLocker 解锁成功",
		"encryption_method", fmt.Sprintf("0x%04X", result.EncryptionMethod),
		"volume_uuid", fmt.Sprintf("%X", result.VolumeIdentifier))

	wailsRuntime.EventsEmit(a.ctx, "bitlocker:unlocked", map[string]any{
		"encryptionMethod": fmt.Sprintf("0x%04X", result.EncryptionMethod),
		"volumeUUID":       fmt.Sprintf("%X", result.VolumeIdentifier),
	})

	// 记录上下文 + 初始化快照（与 StartScan 对齐）
	a.mu.Lock()
	a.currentDrive = types.DriveInfo{Path: drivePath + " (BitLocker 已解锁)"}
	a.currentMode = mode
	a.mu.Unlock()

	a.scanSnapshotMu.Lock()
	a.scanProgress = types.ScanProgress{}
	a.scanFiles = nil
	a.scanActive = true
	a.scanSnapshotMu.Unlock()

	callbacks := recovery.ScanCallbacks{
		OnProgress: func(p types.ScanProgress) {
			a.scanSnapshotMu.Lock()
			merged := mergeScanProgress(a.scanProgress, p)
			a.scanProgress = merged
			a.scanSnapshotMu.Unlock()
			wailsRuntime.EventsEmit(a.ctx, "scan:progress", merged)
		},
		OnFileFound: func(f *types.RecoveredFile) {
			a.scanSnapshotMu.Lock()
			a.scanFiles = append(a.scanFiles, f)
			a.scanSnapshotMu.Unlock()
			a.emitFileFoundBatched(f)
		},
	}

	stopPersist := make(chan struct{})
	go a.persistLoop(stopPersist)

	stopHeartbeat := make(chan struct{})
	go a.emitScanHeartbeat(stopHeartbeat, time.Now())

	go func() {
		defer func() {
			// 扫描结束统一关闭 reader 链（DecryptingReader.Close 会透传到 underlying）
			if err := result.Reader.Close(); err != nil {
				appLogger.Warn("关闭 BitLocker DecryptingReader 失败", "err", err)
			}
		}()

		scanResult, err := a.engine.ScanWithReader(result.Reader, types.ScanMode(mode), callbacks)
		close(stopPersist)
		close(stopHeartbeat)

		a.scanSnapshotMu.Lock()
		a.scanActive = false
		a.scanSnapshotMu.Unlock()

		if err != nil {
			appLogger.Warn("BitLocker 卷扫描出错", "err", err)
			a.emitScanError(err.Error())
			return
		}
		appLogger.Info("BitLocker 卷扫描完成", "files", len(scanResult.Files))
		a.saveSnapshot(true)
		a.emitScanCompleted(scanResult)
	}()

	return nil
}

// UnlockBitLockerWithMemoryImage 用一份"内存镜像 / 休眠文件"里搜出来的 VMK 解锁
// TPM-only / TPM+PIN 等无法跨平台直接解的 BitLocker 保护器。
//
// 现实路径：
//  1. 用户从原 Windows 抓 hiberfil.sys（C:\hiberfil.sys，需要管理员）或用 winpmem
//     / DumpIt 抓内存 dump
//  2. 把 .raw / hiberfil.sys 路径传过来
//  3. 我们扫一遍找出能解开 VMK datum 的 32 字节候选
//  4. 用 VMK → FVEK → DecryptingReader → engine.ScanWithReader 完整链
//
// 这是 Passware / Elcomsoft 等专业取证工具用的同款"memory-based" 攻击；
// 完全合法，只要被恢复的数据是用户自己的（被偷电脑、忘记密码、合规取证）。
func (a *App) UnlockBitLockerWithMemoryImage(
	drivePath, volumeOffsetHex, memImagePath, mode string,
) error {
	if drivePath == "" || memImagePath == "" {
		return fmt.Errorf("drivePath / memImagePath 不能为空")
	}
	if mode == "" {
		mode = string(types.ScanFull)
	}
	if !a.IsAdmin() {
		return fmt.Errorf("需要管理员 / root 权限才能读原始磁盘设备")
	}
	a.mu.Lock()
	if a.engine.IsScanning() {
		a.mu.Unlock()
		return fmt.Errorf("已有扫描任务正在执行，请先停止当前扫描")
	}
	a.mu.Unlock()

	var volumeOffset int64
	if _, err := fmt.Sscanf(volumeOffsetHex, "%x", &volumeOffset); err != nil {
		return fmt.Errorf("volumeOffset 解析失败: %w", err)
	}

	// 1. 打开磁盘 + 检测 BitLocker
	underlying := disk.NewReader(drivePath)
	if err := underlying.Open(); err != nil {
		return fmt.Errorf("打开磁盘失败: %w", err)
	}
	bvolume, err := bitlocker.Detect(underlying, volumeOffset)
	if err != nil || bvolume == nil {
		underlying.Close()
		return fmt.Errorf("此偏移不是 BitLocker 卷")
	}

	// 2. 打开内存镜像 reader（image file 模式即可，磁盘 reader 已经支持文件）
	memReader := disk.NewReader(memImagePath)
	if err := memReader.Open(); err != nil {
		underlying.Close()
		return fmt.Errorf("打开内存镜像失败: %w", err)
	}

	// 3. 找一个 VMK datum（任意一个能用就行；通常 TPM 保护类型 = 0x100）
	mb, err := loadFirstFVEMetadata(underlying, bvolume)
	if err != nil {
		underlying.Close()
		memReader.Close()
		return fmt.Errorf("读 FVE metadata 失败: %w", err)
	}
	vmks := mb.FindVMKs()
	if len(vmks) == 0 {
		underlying.Close()
		memReader.Close()
		return fmt.Errorf("metadata 里没有 VMK 保护器")
	}
	// 取第一个 —— 多 VMK 的话每个都能解出同一个 VMK，所以挑哪个无所谓
	vmkDatum := &vmks[0]

	appLogger.Info("VMK 内存搜索开始", "drive", drivePath, "mem", memImagePath)

	// 4. 内存搜 VMK，进度回调到前端
	progressCb := func(scanned, total int64) {
		wailsRuntime.EventsEmit(a.ctx, "bitlocker:memScanProgress", map[string]int64{
			"scanned": scanned,
			"total":   total,
		})
	}
	ctx, cancel := context.WithCancel(a.ctx)
	defer cancel()
	res, err := bitlocker.SearchVMKInMemoryImage(ctx, memReader, vmkDatum, progressCb)
	if err != nil {
		underlying.Close()
		memReader.Close()
		return fmt.Errorf("VMK 内存搜索失败: %w", err)
	}
	memReader.Close()
	appLogger.Info("VMK 已从内存找到", "iter", res.Iterations, "hit_offset", res.HitOffset)

	// 5. 用搜到的 VMK 提 FVEK + 构造解密 reader
	fvek, method, err := bitlocker.ExtractFVEKFromMetadata(mb, res.VMK)
	if err != nil {
		underlying.Close()
		return fmt.Errorf("FVEK 提取失败: %w", err)
	}
	sectorCipher, err := bitlocker.BuildSectorCipherForMethodPublic(fvek, method)
	if err != nil {
		underlying.Close()
		return fmt.Errorf("构造 BitLocker sector cipher (method=0x%04X) 失败: %w", method, err)
	}
	// 8192 sector cache ≈ 4MB @ 512B / 32MB @ 4096B —— 覆盖 NTFS MFT hot 区，
	// 加密卷扫描时同 sector 反复解密的代价省掉
	dec, err := bitlocker.NewDecryptingReaderWithCache(underlying, sectorCipher, bvolume.OEMID, 8192)
	if err != nil {
		underlying.Close()
		return fmt.Errorf("构造 BitLocker decrypting reader 失败: %w", err)
	}
	dec.SetVolumeOffset(bvolume.Offset)
	if vh := mb.FindVolumeHeaderInfo(); vh != nil && vh.PlaintextHeaderSize > 0 {
		dec.SetPlainTextHeaderEnd(vh.PlaintextHeaderSize)
	}

	wailsRuntime.EventsEmit(a.ctx, "bitlocker:unlocked", map[string]any{
		"encryptionMethod": fmt.Sprintf("0x%04X", method),
		"volumeUUID":       fmt.Sprintf("%X", mb.VolumeIdentifier),
		"unlockMode":       "memory-image",
	})

	// 6. 走和 UnlockBitLockerAndScan 完全一致的扫描启动流程
	a.startScanWithUnlockedReader(dec, drivePath+" (BitLocker via memory image)", mode)
	return nil
}

// loadFirstFVEMetadata 把 UnlockBitLockerVolumeWithRecoveryKey 里"试三个 metadata block"
// 的逻辑独立出来给其他入口复用
func loadFirstFVEMetadata(underlying disk.DiskReader, bvolume *bitlocker.Volume) (*bitlocker.FVEMetadataBlock, error) {
	var mb *bitlocker.FVEMetadataBlock
	var lastErr error
	for _, off := range []int64{
		bvolume.FVEMetaBlockOffset1,
		bvolume.FVEMetaBlockOffset2,
		bvolume.FVEMetaBlockOffset3,
	} {
		if off <= 0 {
			continue
		}
		mb, lastErr = bitlocker.ParseFVEMetadataBlock(underlying, bvolume.Offset+off)
		if mb != nil {
			return mb, nil
		}
	}
	if lastErr != nil {
		return nil, lastErr
	}
	return nil, fmt.Errorf("三个 FVE metadata block 全部解析失败")
}

// startScanWithUnlockedReader 把 UnlockBitLockerAndScan 里的"goroutine 启动 + 事件桥"
// 抽出来共用，给两种解锁路径（recovery key / memory image）都用同一段流程。
func (a *App) startScanWithUnlockedReader(reader *bitlocker.DecryptingReader, driveLabel, mode string) {
	a.mu.Lock()
	a.currentDrive = types.DriveInfo{Path: driveLabel}
	a.currentMode = mode
	a.mu.Unlock()

	a.scanSnapshotMu.Lock()
	a.scanProgress = types.ScanProgress{}
	a.scanFiles = nil
	a.scanActive = true
	a.scanSnapshotMu.Unlock()

	callbacks := recovery.ScanCallbacks{
		OnProgress: func(p types.ScanProgress) {
			a.scanSnapshotMu.Lock()
			merged := mergeScanProgress(a.scanProgress, p)
			a.scanProgress = merged
			a.scanSnapshotMu.Unlock()
			wailsRuntime.EventsEmit(a.ctx, "scan:progress", merged)
		},
		OnFileFound: func(f *types.RecoveredFile) {
			a.scanSnapshotMu.Lock()
			a.scanFiles = append(a.scanFiles, f)
			a.scanSnapshotMu.Unlock()
			a.emitFileFoundBatched(f)
		},
	}

	stopPersist := make(chan struct{})
	go a.persistLoop(stopPersist)

	stopHeartbeat := make(chan struct{})
	go a.emitScanHeartbeat(stopHeartbeat, time.Now())

	go func() {
		defer reader.Close()
		scanResult, err := a.engine.ScanWithReader(reader, types.ScanMode(mode), callbacks)
		close(stopPersist)
		close(stopHeartbeat)
		a.scanSnapshotMu.Lock()
		a.scanActive = false
		a.scanSnapshotMu.Unlock()
		if err != nil {
			a.emitScanError(err.Error())
			return
		}
		a.saveSnapshot(true)
		a.emitScanCompleted(scanResult)
	}()
}

// SummarizeBitLockerProtectors 暴露给前端的"该 BitLocker 卷有哪些保护器、各能不能解"
// 的清单，让 UI 在解锁前就能告诉用户该用 recovery / password / startup-key / memory-image。
func (a *App) SummarizeBitLockerProtectors(drivePath, volumeOffsetHex string) ([]bitlocker.ProtectorSummary, error) {
	if drivePath == "" {
		return nil, fmt.Errorf("drivePath 为空")
	}
	var volumeOffset int64
	if _, err := fmt.Sscanf(volumeOffsetHex, "%x", &volumeOffset); err != nil {
		return nil, fmt.Errorf("volumeOffset 解析失败: %w", err)
	}
	reader := disk.NewReader(drivePath)
	if err := reader.Open(); err != nil {
		return nil, fmt.Errorf("打开磁盘失败: %w", err)
	}
	defer reader.Close()
	bvolume, err := bitlocker.Detect(reader, volumeOffset)
	if err != nil || bvolume == nil {
		return nil, fmt.Errorf("此偏移不是 BitLocker 卷")
	}
	mb, err := loadFirstFVEMetadata(reader, bvolume)
	if err != nil {
		return nil, err
	}
	return bitlocker.SummarizeProtectors(mb), nil
}

// RAIDScanRequest 是前端构造 RAID 阵列扫描时的输入。
//
// 字段语义：
//
//	Level         "raid0" / "raid1" / "raid5"
//	DiskPaths     按"原阵列编号顺序"排好的物理盘 / 镜像路径；缺失盘传空字符串 ""
//	StripeBytes   条带大小（typical 65536 / 131072 / 524288）
//	Mode          扫描模式 quick/deep/full
type RAIDScanRequest struct {
	Level       string   `json:"level"`
	DiskPaths   []string `json:"diskPaths"`
	StripeBytes int64    `json:"stripeBytes"`
	Mode        string   `json:"mode"`
}

// DetectRAIDArrays 从一组盘读 mdadm v1.x superblock，按 array UUID 聚合
// 返回可直接组装的阵列（level / chunkBytes / 按 role 排好序的成员盘路径）。
//
// 前端流程：用户多选盘 → 调本接口 → 展示识别出的阵列 → 一键填入 StartRAIDScan 表单。
func (a *App) DetectRAIDArrays(paths []string) ([]volmgr.DetectedArray, error) {
	arrays, errs := volmgr.DetectRAIDArrays(paths)
	if len(arrays) == 0 && len(errs) > 0 {
		// 没识别出任何阵列且有错误 → 返回第一个错误让用户看清楚原因
		return nil, errs[0]
	}
	return arrays, nil
}

// StartRAIDScan 把多个物理盘 / 镜像按 RAID 规则虚拟拼成一个连续设备，
// 然后跑标准 NTFS / carver 等扫描流程。
//
// 这是给"被偷电脑里硬盘是 RAID 阵列"或"NAS 拆出 4 块盘"等场景用。
func (a *App) StartRAIDScan(req RAIDScanRequest) error {
	if len(req.DiskPaths) < 2 {
		return fmt.Errorf("RAID 至少 2 块盘")
	}
	if !a.IsAdmin() {
		return fmt.Errorf("需要管理员 / root 权限才能读原始磁盘设备")
	}
	a.mu.Lock()
	if a.engine.IsScanning() {
		a.mu.Unlock()
		return fmt.Errorf("已有扫描任务正在执行，请先停止当前扫描")
	}
	a.mu.Unlock()

	if req.Mode == "" {
		req.Mode = string(types.ScanFull)
	}

	var level raid.Level
	switch req.Level {
	case "raid0":
		level = raid.Level0
	case "raid1":
		level = raid.Level1
	case "raid5":
		level = raid.Level5
	default:
		return fmt.Errorf("不支持的 RAID level: %q", req.Level)
	}

	// 打开每块盘（空字符串 = 缺失，传 nil）
	disks := make([]disk.DiskReader, len(req.DiskPaths))
	openedReaders := []disk.DiskReader{}
	for i, p := range req.DiskPaths {
		if p == "" {
			disks[i] = nil
			continue
		}
		dr := disk.NewReader(p)
		if err := dr.Open(); err != nil {
			for _, r := range openedReaders {
				r.Close()
			}
			return fmt.Errorf("打开 disk[%d] %q 失败: %w", i, p, err)
		}
		disks[i] = dr
		openedReaders = append(openedReaders, dr)
	}

	rdr, err := raid.NewReader(raid.Config{
		Level:       level,
		Disks:       disks,
		StripeBytes: req.StripeBytes,
	})
	if err != nil {
		for _, r := range openedReaders {
			r.Close()
		}
		return fmt.Errorf("RAID 配置错: %w", err)
	}

	appLogger.Info("启动 RAID 扫描", "level", req.Level, "disks", len(req.DiskPaths), "stripe", req.StripeBytes)

	// 走和 BitLocker 解锁后扫描相同的"goroutine + 事件桥"模板
	a.mu.Lock()
	a.currentDrive = types.DriveInfo{Path: fmt.Sprintf("RAID(%s, %d 盘)", req.Level, len(req.DiskPaths))}
	a.currentMode = req.Mode
	a.mu.Unlock()

	a.scanSnapshotMu.Lock()
	a.scanProgress = types.ScanProgress{}
	a.scanFiles = nil
	a.scanActive = true
	a.scanSnapshotMu.Unlock()

	callbacks := recovery.ScanCallbacks{
		OnProgress: func(p types.ScanProgress) {
			a.scanSnapshotMu.Lock()
			merged := mergeScanProgress(a.scanProgress, p)
			a.scanProgress = merged
			a.scanSnapshotMu.Unlock()
			wailsRuntime.EventsEmit(a.ctx, "scan:progress", merged)
		},
		OnFileFound: func(f *types.RecoveredFile) {
			a.scanSnapshotMu.Lock()
			a.scanFiles = append(a.scanFiles, f)
			a.scanSnapshotMu.Unlock()
			a.emitFileFoundBatched(f)
		},
	}

	stopPersist := make(chan struct{})
	go a.persistLoop(stopPersist)
	stopHeartbeat := make(chan struct{})
	go a.emitScanHeartbeat(stopHeartbeat, time.Now())
	go func() {
		defer rdr.Close()
		scanResult, err := a.engine.ScanWithReader(rdr, types.ScanMode(req.Mode), callbacks)
		close(stopPersist)
		close(stopHeartbeat)
		a.scanSnapshotMu.Lock()
		a.scanActive = false
		a.scanSnapshotMu.Unlock()
		if err != nil {
			a.emitScanError(err.Error())
			return
		}
		a.saveSnapshot(true)
		a.emitScanCompleted(scanResult)
	}()
	return nil
}

// ScanEncryptedVolumes 在指定盘上检测 BitLocker / APFS / FileVault 卷。
//
// 本工具**不解密**任何加密卷 —— 只检测它们存在让用户/取证人员知道。
// 对于这些卷，提示用户用专门工具继续：
//   - BitLocker: dislocker（开源）/ R-Studio / Windows 本机 RecoveryKey
//   - FileVault: 必须有用户登录密码或 Institutional Key，专业工具如 R-Studio Mac
//
// 调用方典型用法：用户在 WelcomePage 选盘前，先把所有盘各扫一遍出加密卷预警。
func (a *App) ScanEncryptedVolumes(drivePath string) ([]EncryptedVolumeInfo, error) {
	if drivePath == "" {
		return nil, fmt.Errorf("drivePath 为空")
	}
	reader := disk.NewReader(drivePath)
	// Open 加 5s 超时：dirty U 盘 / 系统级 chkdsk 中的盘 CreateFile 可能 hang
	// 这里宁可放弃这块盘的加密卷预警，也不能让整个启动流程被卡住
	if err := disk.OpenWithTimeout(reader, 5*time.Second); err != nil {
		return nil, fmt.Errorf("打开磁盘失败: %w", err)
	}
	defer reader.Close()

	var out []EncryptedVolumeInfo

	// 1. BitLocker 卷扫描（Windows 加密）
	// 用 FindVolumesFast：只检测 offset 0 + GPT/MBR 分区起始，
	// 避免在多 TB 盘上做几分钟的全盘 brute-force（启动阶段对所有盘并行扫）。
	blScanner := bitlocker.NewScanner(reader)
	if vols, err := blScanner.FindVolumesFast(); err == nil {
		for _, v := range vols {
			out = append(out, EncryptedVolumeInfo{
				DrivePath: drivePath,
				Kind:      "bitlocker",
				Offset:    v.Offset,
				Encrypted: true,
				Note:      "BitLocker 加密卷。本工具支持用 recovery key 解锁；也可用 dislocker / R-Studio / Windows 系统恢复",
			})
		}
	}

	// 2a. HFS+ / HFSX 卷（老 macOS / Time Machine 备份盘）—— 诊断用，fast path 即可
	if vols, err := hfsplus.NewScanner(reader).FindVolumes(a.ctx, hfsplus.FindOptions{}); err == nil {
		for _, v := range vols {
			label := "HFS+"
			if v.IsHFSX {
				label = "HFSX"
			}
			out = append(out, EncryptedVolumeInfo{
				DrivePath: drivePath,
				Kind:      "hfsplus",
				Offset:    v.Offset,
				Name:      label,
				Encrypted: false,
				Note:      fmt.Sprintf("%s 卷（block=%d total=%d files=%d）。Catalog B-tree + Extents Overflow 已支持", label, v.BlockSize, v.TotalBlocks, v.FileCount),
			})
		}
	}
	// 2b. ReFS 卷（Server / Win11 Pro for Workstations）—— 诊断 fast path
	// v2.8.26: 用 BruteForce=false 走 offset 0 fast path。之前 ReFS 是全套 scanner 里
	// 唯一不接受 FindOptions 的，永远做全盘 4MB 步进扫描；2TB SSD 上跑 ~11 分钟，
	// 用户在 welcome 页每选一次盘都会触发，看到的就是"取消扫描后 IO 不停"。
	if vols, err := refs.NewScanner(reader).FindVolumes(a.ctx, refs.FindOptions{}); err == nil {
		for _, v := range vols {
			out = append(out, EncryptedVolumeInfo{
				DrivePath: drivePath,
				Kind:      "refs",
				Offset:    v.Offset,
				Name:      fmt.Sprintf("ReFS v%d.%d", v.MajorVersion, v.MinorVersion),
				Encrypted: false,
				Note:      "ReFS 卷。Minstore page 索引 + 启发式 entry 提取已支持（M$ 规范未公开，为 best-effort）",
			})
		}
	}

	// 3. APFS 容器扫描（含 FileVault 检测）—— 诊断用，fast path 即可
	apfsScanner := apfs.NewScanner(reader)
	if containers, err := apfsScanner.FindContainers(a.ctx, apfs.FindOptions{}); err == nil {
		for _, c := range containers {
			for _, v := range c.Volumes {
				kind := "apfs-volume"
				note := "APFS 卷。omap + fs B-tree 文件枚举已支持；含 snapshot / FileVault 解锁路径"
				if v.IsEncrypted {
					kind = "filevault"
					note = "FileVault 加密 APFS 卷。点解锁按钮输入用户密码；完整链 keybag → PBKDF2 → AES-KeyWrap → VEK → XTS"
				}
				out = append(out, EncryptedVolumeInfo{
					DrivePath: drivePath,
					Kind:      kind,
					Offset:    c.Offset,
					Name:      v.Name,
					UUID:      formatGUIDMixedEndian(v.UUID),
					Encrypted: v.IsEncrypted,
					Note:      note,
				})
			}
		}
	}

	// 3b. LUKS / LUKS2 卷（Linux 全盘加密标准）—— 同时支持本工具内置解锁
	if h, err := luks.Detect(reader, 0); err == nil && h != nil {
		note := fmt.Sprintf("LUKS%d 加密卷（%s-%s，UUID=%s）。本工具支持密码解锁；命中 keyslot 后用 NTFS / ext4 等扫描器走原路径",
			h.Version, h.CipherName, h.CipherMode, h.UUID)
		if h.Version == 2 {
			note = fmt.Sprintf("LUKS2 加密卷（label=%q）。本工具支持 Argon2id + AES-XTS 主流配置；密码解锁后走 ext4 / NTFS 等扫描器", h.Label)
		}
		out = append(out, EncryptedVolumeInfo{
			DrivePath: drivePath,
			Kind:      fmt.Sprintf("luks%d", h.Version),
			Offset:    h.Offset,
			UUID:      h.UUID,
			Name:      h.Label,
			Encrypted: true,
			Note:      note,
		})
	}

	// 3c. VeraCrypt / TrueCrypt 启发式探针（offset 0 高熵 + 无已知 fs magic）
	// 注意：VC 容器没有明文 magic，全靠熵 + 排除法；可能假阳性，在 Note 里告诉用户
	if hint, err := veracrypt.Detect(reader, 0); err == nil && hint != nil {
		out = append(out, EncryptedVolumeInfo{
			DrivePath: drivePath,
			Kind:      "veracrypt",
			Offset:    hint.Offset,
			Encrypted: true,
			Note:      hint.Note + "（本工具内置解锁：用密码尝试 SHA-512 / SHA-256 / RIPEMD-160）",
		})
	}

	// 4. 卷管理器成员识别（mdadm / LVM2 / Storage Spaces）— 不是加密卷，但同样会让
	//    普通扫描"扫不出文件"，给用户同样的预警
	for _, m := range volmgr.DetectAll(reader) {
		out = append(out, EncryptedVolumeInfo{
			DrivePath: drivePath,
			Kind:      m.Type,
			Offset:    0,
			Name:      m.Type,
			Encrypted: false,
			Note:      m.Hint,
		})
	}

	// 去重：同一 (kind, drivePath, offset) 可能被 BitLocker 扫描和 APFS 扫描各命中一次
	return dedupeEncryptedVolumes(out), nil
}

// dedupeEncryptedVolumes 按 (kind, drivePath, offset) 键去重，保留第一个出现的条目。
func dedupeEncryptedVolumes(in []EncryptedVolumeInfo) []EncryptedVolumeInfo {
	seen := make(map[string]bool, len(in))
	out := make([]EncryptedVolumeInfo, 0, len(in))
	for _, v := range in {
		k := v.Kind + "|" + v.DrivePath + "|" + fmt.Sprintf("%d", v.Offset)
		if seen[k] {
			continue
		}
		seen[k] = true
		out = append(out, v)
	}
	return out
}

// formatGUIDMixedEndian 把 16 字节按 Microsoft/GPT 混合字节序输出为标准 UUID 字符串：
//
//	前 3 段（4/2/2 字节）是 little-endian，后 2 段（2/6 字节）是 big-endian。
//	与 Windows 磁盘管理器 / GPT 工具看到的格式一致。
func formatGUIDMixedEndian(u [16]byte) string {
	// LE 反转前三段
	p1 := []byte{u[3], u[2], u[1], u[0]}
	p2 := []byte{u[5], u[4]}
	p3 := []byte{u[7], u[6]}
	p4 := u[8:10]
	p5 := u[10:16]
	return fmt.Sprintf("%X-%X-%X-%X-%X", p1, p2, p3, p4, p5)
}

// ListShadowCopies 枚举本机 Volume Shadow Copy 快照。
// 非 Windows 平台返回 nil，让前端礼貌地隐藏 VSS 区块，不报错。
// 失败（无权限 / 无快照）返回空切片 + nil error。
func (a *App) ListShadowCopies() ([]vss.Shadow, error) {
	shadows, err := vss.ListShadows(a.ctx)
	if err != nil {
		if err == vss.ErrNotSupported {
			return nil, nil // 静默
		}
		appLogger.Info("VSS 枚举失败", "err", err)
		return []vss.Shadow{}, nil // 容错：UI 显示"没有快照"即可
	}
	return shadows, nil
}

// GPTPartitionInfo 是 gpt.PartitionInfo 的本地 type alias，保留旧名以兼容
// Wails 自动生成的前端绑定（frontend/wailsjs/go/main/App.d.ts 里引用的是
// main.GPTPartitionInfo）。新代码直接用 gpt.PartitionInfo 即可。
type GPTPartitionInfo = gpt.PartitionInfo

// RecoverGPTPartitions 从盘尾备份 GPT 恢复丢失的分区表。
//
// **GPT 在物理盘上**，逻辑卷（\\.\C: / \\.\G:）只是其中一个分区，没有 GPT 头。
// v2.8.3 修：自动把 Windows 逻辑卷路径解析回底层物理盘，避免"读 0 字节"错误。
// v2.8.33: 返回 GPTPartitionInfo DTO（带 JSON tag 和解码字段），代替原始
// gpt.Partition struct（前端读字段全 undefined 的根因）。
func (a *App) RecoverGPTPartitions(drivePath string) ([]gpt.PartitionInfo, error) {
	if drivePath == "" {
		return nil, fmt.Errorf("drivePath 为空")
	}
	// Windows 逻辑卷 → 物理盘（非 Windows 平台 no-op，原样返回）
	resolved := disk.ResolveToPhysicalDriveWindows(drivePath)
	r := disk.NewReader(resolved)
	if err := r.Open(); err != nil {
		return nil, fmt.Errorf("打开磁盘 %s: %w", resolved, err)
	}
	defer r.Close()

	var rawParts []gpt.Partition
	var err error
	// 先试主表
	if h, hErr := gpt.ReadPrimaryHeader(r); hErr == nil && h.IsValidCRC {
		rawParts, err = gpt.ReadPartitions(r, h)
	} else {
		_, rawParts, err = gpt.RecoverFromBackup(r)
	}
	if err != nil {
		return nil, err
	}

	out := make([]gpt.PartitionInfo, 0, len(rawParts))
	for i, p := range rawParts {
		guid := gpt.FormatGUID(p.TypeGUID)
		sz := p.SizeBytes()
		out = append(out, gpt.PartitionInfo{
			Index:     i + 1,
			Name:      p.Name,
			TypeGUID:  guid,
			TypeName:  gpt.TypeNameByGUID(guid),
			FirstLBA:  p.StartLBA,
			LastLBA:   p.EndLBA,
			SizeBytes: sz,
			SizeHuman: types.FormatSize(int64(sz)),
		})
	}
	return out, nil
}

// QueryDiskHealth 读 SMART（早已实现，上次漏挂 binding — 本轮同步补绑定）
// 已存在，不再重复定义

// QuerySEDStatus TCG OPAL 自加密硬盘锁定检测
func (a *App) QuerySEDStatus(drivePath string) (*sed.SEDStatus, error) {
	ctx, cancel := context.WithTimeout(a.ctx, 10*time.Second)
	defer cancel()
	return sed.QueryStatus(ctx, drivePath)
}

// UnlockFileVaultVolume 用用户输入的 password 解 FileVault 卷的 keybag → VEK → 注入 engine。
//
// 输入：
//
//	drivePath     磁盘路径（或镜像）
//	volumeUUID    目标卷的 APFS volume UUID（32 hex char 或 UUID 标准格式）
//	password      用户密码
//	salt          来自 PreBoot plist（用户可手动提供；macOS 上也可从 diskutil 拿）
//	iter          PBKDF2 迭代数（典型 ~100000，来自 PreBoot plist）
//
// 成功后，engine.APFS 扫描路径会自动对该 UUID 卷启用透明解密 reader。
func (a *App) UnlockFileVaultVolume(drivePath, volumeUUID, password string, salt []byte, iter int) error {
	if drivePath == "" || password == "" {
		return fmt.Errorf("drivePath / password 不能为空")
	}
	uuid, err := parseHexUUID(volumeUUID)
	if err != nil {
		return fmt.Errorf("volumeUUID 解析失败: %w", err)
	}
	r := disk.NewReader(drivePath)
	if err := r.Open(); err != nil {
		return fmt.Errorf("打开磁盘 %s 失败（FileVault unlock）: %w", drivePath, err)
	}
	defer r.Close()

	containers, err := apfs.NewScanner(r).FindContainers(a.ctx, apfs.FindOptions{})
	if err != nil || len(containers) == 0 {
		return fmt.Errorf("未在 %s 找到 APFS 容器", drivePath)
	}

	var targetCont *apfs.Container
	var targetVol *apfs.Volume
	for _, c := range containers {
		for i := range c.Volumes {
			if c.Volumes[i].UUID == uuid {
				targetCont = c
				targetVol = &c.Volumes[i]
				break
			}
		}
		if targetVol != nil {
			break
		}
	}
	if targetVol == nil {
		return fmt.Errorf("未找到 UUID 为 %X 的卷", uuid)
	}
	if !targetVol.IsEncrypted {
		return fmt.Errorf("卷未加密，无需解锁")
	}

	// 读卷级 keybag
	kb, err := apfs.ReadKeyBagFromVolume(r, targetCont, targetVol)
	if err != nil {
		return fmt.Errorf("读 keybag: %w", err)
	}
	// 在 keybag 里找 wrapped VEK + wrapped KEK
	wv := kb.FindEntry(uuid, apfs.KeyBagTagWrappedVEK)
	wk := kb.FindEntry(uuid, apfs.KeyBagTagWrappedKEK)
	if wv == nil || wk == nil {
		return fmt.Errorf("keybag 缺 wrappedVEK 或 wrappedKEK entry")
	}
	if iter <= 0 {
		iter = 100000
	}
	derived := apfs.DeriveKeyFromPassword(password, salt, iter, 32)
	vek, err := apfs.UnwrapVEKWithDerivedKey(derived, wk.KeyData, wv.KeyData)
	if err != nil {
		return fmt.Errorf("解 VEK: %w", err)
	}
	a.engine.SetAPFSVEK(uuid, vek)
	appLogger.Info("FileVault VEK 已注入", "volume", fmt.Sprintf("%X", uuid))
	return nil
}

// parseHexUUID 接受 "XXXXXXXX-XXXX-..." 或 32 hex char 的 UUID 字符串
func parseHexUUID(s string) ([16]byte, error) {
	var out [16]byte
	clean := strings.ReplaceAll(s, "-", "")
	if len(clean) != 32 {
		return out, fmt.Errorf("UUID 长度 %d != 32 hex chars", len(clean))
	}
	for i := 0; i < 16; i++ {
		var b byte
		if _, err := fmt.Sscanf(clean[i*2:i*2+2], "%02x", &b); err != nil {
			return out, err
		}
		out[i] = b
	}
	return out, nil
}

// ListAPFSSnapshots 枚举磁盘上所有 APFS 容器里的 snapshot
type APFSSnapshotInfo struct {
	DrivePath       string          `json:"drivePath"`
	ContainerOffset int64           `json:"containerOffset"`
	Snapshots       []apfs.Snapshot `json:"snapshots"`
}

func (a *App) ListAPFSSnapshots(drivePath string) ([]APFSSnapshotInfo, error) {
	r := disk.NewReader(drivePath)
	if err := r.Open(); err != nil {
		return nil, err
	}
	defer r.Close()
	containers, err := apfs.NewScanner(r).FindContainers(a.ctx, apfs.FindOptions{})
	if err != nil {
		return nil, err
	}
	var out []APFSSnapshotInfo
	for _, c := range containers {
		omap, err := apfs.LoadOmap(r, c.Offset, c.BlockSize, c.OmapOID)
		if err != nil {
			continue
		}
		for _, v := range c.Volumes {
			if v.RootTreeOID == 0 {
				continue
			}
			snaps, err := apfs.EnumerateSnapshots(r, c.Offset, c.BlockSize, omap, v.RootTreeOID)
			if err != nil || len(snaps) == 0 {
				continue
			}
			out = append(out, APFSSnapshotInfo{
				DrivePath:       drivePath,
				ContainerOffset: c.Offset,
				Snapshots:       snaps,
			})
		}
	}
	return out, nil
}
