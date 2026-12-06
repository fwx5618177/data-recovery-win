package appcore

import (
	"context"
	"fmt"
	"os"
	"sync"
	"time"

	wailsRuntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"data-recovery/internal/diag"
	"data-recovery/internal/disk"
	"data-recovery/internal/forensics"
	"data-recovery/internal/logging"
	"data-recovery/internal/recovery"
	"data-recovery/internal/types"
	"data-recovery/internal/updater"
)

// imagingMu 序列化 DumpDisk 调用 —— 一次只允许一个 dump 任务
var imagingMu sync.Mutex

// ============================================================
// 恢复
// ============================================================

// ValidateOutputDir 允许前端在用户选目录后立即做校验，不必等到真正点"开始恢复"。
// 返回空字符串表示可用；非空即为错误提示（同盘/权限不足等）。
func (a *App) ValidateOutputDir(outputDir string) string {
	if err := a.engine.ValidateRecoveryTarget(outputDir); err != nil {
		return err.Error()
	}
	return ""
}

// StartRecovery 开始恢复指定的文件
// fileIDs: 要恢复的文件 ID 列表
// outputDir: 恢复文件的输出目录
func (a *App) StartRecovery(fileIDs []string, outputDir string) error {
	return a.StartRecoveryEx(fileIDs, outputDir, false)
}

// StartRecoveryWithOptions 带完整选项（allowSameDisk + archiveByExifDate）的恢复入口。
func (a *App) StartRecoveryWithOptions(fileIDs []string, outputDir string, allowSameDisk, archiveByExifDate bool) error {
	return a.startRecoveryInternal(fileIDs, outputDir, allowSameDisk, archiveByExifDate)
}

// StartRecoveryEx 是 StartRecovery 的扩展版本，多一个 allowSameDisk 参数。
// allowSameDisk=true 时跳过"恢复目录不能与源盘同一块物理磁盘"的安全检查——
// 仅当用户在前端明确勾选"我已了解风险（可能覆盖源数据）"后才应传 true。
func (a *App) StartRecoveryEx(fileIDs []string, outputDir string, allowSameDisk bool) error {
	return a.startRecoveryInternal(fileIDs, outputDir, allowSameDisk, false)
}

func (a *App) startRecoveryInternal(fileIDs []string, outputDir string, allowSameDisk, archiveByExifDate bool) error {
	if len(fileIDs) == 0 {
		return fmt.Errorf("未选择任何文件进行恢复")
	}
	if outputDir == "" {
		return fmt.Errorf("未指定输出目录")
	}
	if !allowSameDisk {
		if err := a.engine.ValidateRecoveryTarget(outputDir); err != nil {
			return err
		}
	}

	appLogger.Info("开始恢复",
		"files", len(fileIDs),
		"output_dir", outputDir,
		"allow_same_disk", allowSameDisk,
	)

	callbacks := recovery.RecoverCallbacks{
		OnProgress: func(p types.RecoveryProgress) {
			wailsRuntime.EventsEmit(a.ctx, "recovery:progress", p)
		},
	}

	opts := recovery.RecoverOptions{AllowSameDisk: allowSameDisk, ArchiveByExifDate: archiveByExifDate}

	go func() {
		result, err := a.engine.RecoverWithOptions(fileIDs, outputDir, opts, callbacks)
		if err != nil {
			appLogger.Warn("恢复出错", "err", err)
			wailsRuntime.EventsEmit(a.ctx, "recovery:error", err.Error())
			return
		}
		appLogger.Info("恢复结果已发送", "success", result.Succeeded, "failed", result.Failed)

		// v2.8.28: 把 recovery:completed 事件**立刻**发出，让前端立刻切到"恢复完成"页 ——
		// 之前会等 5 个 forensics 步骤（SHA256 walk outputDir / 签名 / TSA / HTML / zip 打包）
		// 跑完才发，期间前端卡在"正在恢复文件 100%"还显示"停止"按钮，外加 outputDir
		// 全盘 SHA256 walk 让用户磁盘 IO 持续几十秒，看起来像"扫描没停"。
		wailsRuntime.EventsEmit(a.ctx, "recovery:completed", result)

		// 取证后处理放到独立 goroutine 跑 —— 用户体验上不阻塞任何东西；失败也只影响
		// 取证证据包，不影响用户已经看到的恢复结果。
		if result.Succeeded > 0 {
			go a.runForensicsPostProcess(outputDir, result)
		}
	}()

	return nil
}

// runForensicsPostProcess 跑取证证据链（manifest / 签名 / HTML / zip bundle）。
//
// v2.8.28 抽到独立 goroutine 跑 —— recovery:completed 事件不再被它阻塞。
// v2.8.30 改用 BuildAndWriteFromPaths —— 只 hash 实际写盘的恢复文件，不再 walk
// 整个 outputDir。修 v2.8.21 用户报"恢复完成后磁盘 IO 不停"的真正成因：
// 之前 BuildAndWrite 用 filepath.Walk(outputDir) 走整个盘根目录（用户经常选 C:\），
// 几十 GB 数据每个文件算 SHA256 是磁盘 IO 灾难，要好几分钟才完成。
func (a *App) runForensicsPostProcess(outputDir string, result *recovery.RecoveryResult) {
	custody := forensics.Custody{
		ToolName:     "DataRecovery",
		ToolVersion:  updater.Version,
		StartedAt:    time.Now().UTC(),
		SourceDevice: a.currentDrive.Path,
	}

	// 收集本次实际写盘的文件 —— 只 hash 这些（毫秒级），不 walk outputDir。
	var recoveredPaths []string
	if result != nil {
		for _, r := range result.Records {
			if r == nil || r.OutputPath == "" {
				continue
			}
			// 只 hash 真正写盘的：State==success 或 partial
			if r.State == recovery.RecoveryStateSuccess || r.State == recovery.RecoveryStatePartial {
				recoveredPaths = append(recoveredPaths, r.OutputPath)
			}
		}
	}

	// v2.8.30: 用 path-based 接口，只 hash 实际恢复的文件，不 walk outputDir。
	// 之前 BuildSignAndWrite 内部又走一遍 walk，所以走 path-based sign 变种。
	sp, err := forensics.BuildSignAndWriteFromPaths(outputDir, custody, recoveredPaths)
	if err != nil {
		appLogger.Warn("签名保管链生成失败（不影响恢复结果）", "err", err)
		return
	}
	appLogger.Info("签名保管链已生成", "path", sp, "files", len(recoveredPaths))

	if rp, err := forensics.GenerateHTMLReport(outputDir); err == nil {
		appLogger.Info("HTML 取证报告已生成", "path", rp)
	}
	if zp, err := forensics.BundleEvidence(outputDir); err == nil {
		appLogger.Info("Evidence Bundle 已生成", "path", zp)
	}
}

// RetryFailedRecovery 基于上一次恢复记录，只对失败/跳过的文件重试。
// outputDir 通常沿用上次，但允许调用方换到别的盘。
func (a *App) RetryFailedRecovery(outputDir string) error {
	ids := a.engine.FailedRecoveryFileIDs()
	if len(ids) == 0 {
		return fmt.Errorf("没有失败或跳过的文件可重试")
	}
	return a.StartRecovery(ids, outputDir)
}

// GetLastRecoveryRecords 给前端展示上一次的每文件结果。
func (a *App) GetLastRecoveryRecords() []*recovery.FileRecoveryRecord {
	return a.engine.GetLastRecoveryResult()
}

// ExportDiagnosticBundle 把日志 / 会话 snapshot / pending manifest 打包成 zip，
// 用户可以直接贴到 GitHub issue。不会包含磁盘扇区 / 密钥 / 用户文件。
//
// destDir 为空时自动写到用户"下载目录"/"桌面"/配置目录。
func (a *App) ExportDiagnosticBundle(destDir, extraNotes string) (string, error) {
	if destDir == "" {
		// v2.8.16: 用 diag.ResolveDefaultExportDir，Windows 上走 SHGetKnownFolderPath
		// 拿真实桌面（处理 OneDrive / 中文 / D: 重定向）。fallback ~/Desktop 然后家目录。
		destDir = diag.ResolveDefaultExportDir()
		if destDir == "" {
			return "", fmt.Errorf("无法确定导出目录：请显式指定 destDir")
		}
	}

	opts := diag.Options{
		DestPath:   destDir,
		AppVersion: updater.Version,
		LogDir:     logging.LogDir(),
		ExtraNotes: extraNotes,
	}
	if a.store != nil {
		opts.SessionFile = a.store.Path()
	}
	if mp, err := updater.ManifestPath(); err == nil {
		if _, e := os.Stat(mp); e == nil {
			opts.PendingFile = mp
		}
	}
	path, err := diag.Export(opts)
	if err != nil {
		return "", fmt.Errorf("导出诊断包失败: %w", err)
	}
	appLogger.Info("诊断包已导出", "path", path)
	return path, nil
}

// ExportRecoveryReport 把最近一次恢复的每文件记录导出成 CSV。
// 返回实际落地的绝对路径。
func (a *App) ExportRecoveryReport(outputDir string) (string, error) {
	records := a.engine.GetLastRecoveryResult()
	if len(records) == 0 {
		return "", fmt.Errorf("尚未有恢复记录可导出")
	}
	path, err := recovery.ExportReportCSV(records, outputDir)
	if err != nil {
		return "", err
	}
	appLogger.Info("恢复报告已导出", "path", path)
	return path, nil
}

// StopRecovery 停止当前正在执行的恢复任务
func (a *App) StopRecovery() {
	appLogger.Info("正在停止恢复")
	a.engine.StopRecovery()
}

// DumpDisk 把源盘整盘 dump 到镜像文件，支持坏道跳过。
// 业界 image-first 恢复工作流的核心一步：源盘只读一次、后续扫描全在镜像上。
// srcDevicePath：源盘（`\\.\PhysicalDriveN` / `/dev/diskN` 等），不接受普通文件路径
// dstImagePath：镜像输出文件，如果已存在会直接失败（避免误覆盖）
// 进度通过 "imaging:progress" / "imaging:completed" / "imaging:error" 事件推送
func (a *App) DumpDisk(srcDevicePath string, dstImagePath string) error {
	if srcDevicePath == "" || dstImagePath == "" {
		return fmt.Errorf("源盘或目标路径为空")
	}

	// 只允许一次 dump 并行运行
	if !imagingMu.TryLock() {
		return fmt.Errorf("已有镜像任务正在进行中，请等待完成或取消")
	}

	ctx, cancel := context.WithCancel(a.ctx)
	a.mu.Lock()
	a.diskDumpCancel = cancel
	a.mu.Unlock()

	go func() {
		defer func() {
			imagingMu.Unlock()
			cancel()
			a.mu.Lock()
			a.diskDumpCancel = nil
			a.mu.Unlock()
		}()

		reader := disk.NewReader(srcDevicePath)
		if err := reader.Open(); err != nil {
			wailsRuntime.EventsEmit(a.ctx, "imaging:error", err.Error())
			wailsRuntime.EventsEmit(a.ctx, "image:dumpError", err.Error())
			return
		}
		defer reader.Close()

		// 同时发 imaging:started + image:dumpStarted 让前端 TasksSidebar 也跟到
		wailsRuntime.EventsEmit(a.ctx, "image:dumpStarted", map[string]string{
			"src": srcDevicePath, "dst": dstImagePath,
		})

		opts := disk.DefaultImageOptions()
		written, err := disk.DumpDiskToImage(ctx, reader, dstImagePath, opts, func(p disk.ImageProgress) {
			wailsRuntime.EventsEmit(a.ctx, "imaging:progress", p)
			// TasksSidebar 用单个 progress 字节数（已成功读 = 写到镜像的字节数）
			wailsRuntime.EventsEmit(a.ctx, "image:dumpProgress", p.BytesOK)
		})
		if err != nil {
			appLogger.Warn("镜像 dump 出错", "err", err, "written", written)
			wailsRuntime.EventsEmit(a.ctx, "imaging:error", err.Error())
			wailsRuntime.EventsEmit(a.ctx, "image:dumpError", err.Error())
			return
		}
		appLogger.Info("镜像 dump 完成", "path", dstImagePath, "bytes", written)
		wailsRuntime.EventsEmit(a.ctx, "imaging:completed", map[string]any{
			"path":  dstImagePath,
			"bytes": written,
		})
		wailsRuntime.EventsEmit(a.ctx, "image:dumpCompleted", map[string]any{
			"path":  dstImagePath,
			"bytes": written,
		})
	}()

	return nil
}

// CancelDiskDump 取消进行中的整盘镜像 dump 任务。
// 取消后已写的部分镜像保留（用户可能想保住已有 X% 数据）。
func (a *App) CancelDiskDump() error {
	a.mu.Lock()
	c := a.diskDumpCancel
	a.mu.Unlock()
	if c == nil {
		return nil
	}
	c()
	appLogger.Info("用户取消整盘镜像 dump")
	return nil
}
