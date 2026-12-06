package appcore

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"data-recovery/internal/dedup"
	"data-recovery/internal/forensics"
	"data-recovery/internal/recovery"
	"data-recovery/internal/types"
	"data-recovery/internal/updater"
)

// FindDuplicateImages 用 aHash 在 outputDir 里找视觉上相似的图片组。
// 返回每个组里的文件路径列表。
func (a *App) FindDuplicateImages(outputDir string, threshold int) ([][]string, error) {
	if outputDir == "" {
		return nil, fmt.Errorf("outputDir 为空")
	}
	if threshold <= 0 {
		threshold = 5
	}

	// v2.8.39: 注册可取消的 context。前端关闭"正在扫描"toast 时调
	// CancelFindDuplicateImages —— 触发本 ctx，让 Walk 回调和 hash 循环
	// 立刻 return ErrCanceled，停止吃 IO。
	a.dedupMu.Lock()
	if a.dedupCancel != nil {
		a.dedupCancel() // 上一次还没结束就被新任务抢走 → 老任务先结束
	}
	ctx, cancel := context.WithCancel(a.ctx)
	a.dedupCancel = cancel
	a.dedupMu.Unlock()
	defer func() {
		a.dedupMu.Lock()
		if a.dedupCancel != nil {
			// 自然结束：清空状态，Cancel 已无效
			a.dedupCancel = nil
		}
		a.dedupMu.Unlock()
		cancel() // 释放 ctx 资源
	}()

	// 收集 outputDir 下所有图片文件
	var paths []string
	var hashes []dedup.AverageHash
	err := filepath.Walk(outputDir, func(p string, info os.FileInfo, err error) error {
		// 用户取消 → 立刻退出 Walk
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil || info.IsDir() {
			return nil
		}
		ext := strings.ToLower(filepath.Ext(p))
		if ext != ".jpg" && ext != ".jpeg" && ext != ".png" && ext != ".gif" {
			return nil
		}
		// #nosec G122 — 用户自己的恢复输出目录不存在 TOCTOU 威胁场景
		f, err := os.Open(p)
		if err != nil {
			return nil
		}
		defer f.Close()
		h, err := dedup.ComputeAverageHash(f)
		if err != nil {
			return nil // 解码失败跳过，不阻塞整体
		}
		paths = append(paths, p)
		hashes = append(hashes, h)
		return nil
	})
	if err != nil {
		if ctx.Err() != nil {
			return nil, fmt.Errorf("查重已取消")
		}
		return nil, err
	}
	// SimilarityGroup 是纯 CPU O(n²)；大目录可能要几秒。再 check 一次。
	if ctx.Err() != nil {
		return nil, fmt.Errorf("查重已取消")
	}
	groups := dedup.SimilarityGroup(hashes, threshold)
	out := make([][]string, 0, len(groups))
	for _, g := range groups {
		row := make([]string, 0, len(g))
		for _, idx := range g {
			row = append(row, paths[idx])
		}
		out = append(out, row)
	}
	return out, nil
}

// CancelFindDuplicateImages 让正在跑的 FindDuplicateImages 立刻退出
// （用户关闭"正在扫描重复图片"toast 时调）。幂等：没在跑就 no-op。
func (a *App) CancelFindDuplicateImages() {
	a.dedupMu.Lock()
	defer a.dedupMu.Unlock()
	if a.dedupCancel != nil {
		a.dedupCancel()
		a.dedupCancel = nil
	}
}

// ExportTimeline 时间线 mactime/JSON 输出。
//
// 优先用 scanFiles（扫描发现的全部候选，含 NTFS/APFS 等带时间戳的）；没有时
// fallback 到 recovery records（仅含恢复记录元数据）。
//
// v2.8.32: 之前 scanFiles 是 carver-only 时 mtime/ctime 全 nil → BuildTimeline
// 返空切片 → 写 0 字节文件。现在 BuildTimeline 给无时间戳的文件兜底写 "found"
// 事件；同时这里加防御：如果走到最后 events 仍是空，明确报错告诉用户原因。
func (a *App) ExportTimeline(outputDir, format string) (string, error) {
	scanFiles := a.scanFiles
	recoveryFiles := a.engine.GetLastRecoveryResult()
	if len(scanFiles) == 0 && len(recoveryFiles) == 0 {
		return "", fmt.Errorf("没有可导出的内容 —— 先做一次扫描或恢复再导时间线")
	}

	var events []forensics.TimelineEvent
	if len(scanFiles) > 0 {
		// 用扫描到的文件（更完整 + 含 NTFS/APFS 时间戳）
		events = forensics.BuildTimeline(scanFiles)
	} else {
		// 从 recovery records 构造最简 event list
		rfs := make([]*types.RecoveredFile, 0, len(recoveryFiles))
		for _, r := range recoveryFiles {
			rfs = append(rfs, &types.RecoveredFile{FileName: r.FileName, Size: r.Size})
		}
		events = forensics.BuildTimeline(rfs)
	}

	if len(events) == 0 {
		// 理论上 v2.8.32 的 BuildTimeline 兜底 "found" 事件后这条不会触发；
		// 留着是防御性 —— 万一未来 BuildTimeline 又改回严格模式，用户能看到明确报错。
		return "", fmt.Errorf("无可导出的时间事件（这是已知问题：纯 carver 雕刻文件没有 FS 时间戳；只有 NTFS/APFS/exFAT 等 FS 扫描结果才有 mtime/ctime）")
	}

	return writeTimelineFile(outputDir, format, events)
}

func writeTimelineFile(outputDir, format string, events []forensics.TimelineEvent) (string, error) {
	if outputDir == "" {
		if home, _ := os.UserHomeDir(); home != "" {
			outputDir = home
		} else {
			outputDir = "."
		}
	}
	var ext, filename string
	switch format {
	case "json":
		ext = ".ndjson"
	default:
		format = "mactime"
		ext = ".body"
	}
	filename = filepath.Join(outputDir, "timeline-"+time.Now().Format("20060102-150405")+ext)
	f, err := os.Create(filename)
	if err != nil {
		return "", err
	}
	defer f.Close()
	switch format {
	case "json":
		if err := forensics.WriteTimelineJSON(f, events); err != nil {
			return "", err
		}
	default:
		if err := forensics.WriteTimelineMACTime(f, events); err != nil {
			return "", err
		}
	}
	return filename, nil
}

// ExportDFXML 取证标准 XML 报告
func (a *App) ExportDFXML(outputDir string) (string, error) {
	files := a.scanFiles
	if len(files) == 0 {
		return "", fmt.Errorf("尚无扫描结果可导出")
	}
	if outputDir == "" {
		if home, _ := os.UserHomeDir(); home != "" {
			outputDir = home
		} else {
			outputDir = "."
		}
	}
	path := filepath.Join(outputDir, "dfxml-"+time.Now().Format("20060102-150405")+".xml")
	f, err := os.Create(path)
	if err != nil {
		return "", err
	}
	defer f.Close()

	// 给 DFXML 加上 source —— 取证场景下"数据来自哪块盘"必须在报告里
	a.mu.Lock()
	driveLabel := a.currentDrive.Path
	a.mu.Unlock()
	source := &forensics.SourceInfo{
		ImageFilename: driveLabel,
		SectorSize:    512,
	}
	return path, forensics.WriteDFXMLWithSource(f, "DataRecovery", updater.Version, source, files)
}

// BuildCustody 把本次恢复出来的文件打成保管链 manifest.json。
//
// v2.8.39 修："手动点保管链工具" 路径回归了 v2.8.21 的整盘 walk bug。
// 之前调 forensics.BuildAndWrite(outputDir, c) —— 内部 filepath.Walk 整个
// outputDir，用户截图显示 process 在读 F:\desktop 下大量 MP4 视频，
// 但其实只恢复了 1 个文件。和 runForensicsPostProcess (v2.8.30 已修) 不一致。
//
// 新策略：
//   - 如果有上次恢复记录 → 只 hash 那些实际写盘的文件路径（BuildAndWriteFromPaths）
//   - 没有恢复记录（罕见：用户独立用本工具）→ 回退到 BuildAndWrite walk 整个 dir
//
// 这样既不变向后兼容（独立模式还工作），又把"用户做了恢复又想要保管链"的
// 典型路径修对，磁盘 IO 从几分钟变成几毫秒。
func (a *App) BuildCustody(outputDir, sourceDevice, operator string) (string, error) {
	c := forensics.Custody{
		ToolName:     "DataRecovery",
		ToolVersion:  updater.Version,
		SourceDevice: sourceDevice,
		OperatorUser: operator,
		StartedAt:    time.Now().UTC(),
	}

	// 优先用上次恢复记录的文件路径列表
	if records := a.engine.GetLastRecoveryResult(); len(records) > 0 {
		var paths []string
		for _, r := range records {
			if r == nil || r.OutputPath == "" {
				continue
			}
			if r.State == recovery.RecoveryStateSuccess || r.State == recovery.RecoveryStatePartial {
				paths = append(paths, r.OutputPath)
			}
		}
		if len(paths) > 0 {
			return forensics.BuildAndWriteFromPaths(outputDir, c, paths)
		}
	}

	// 兜底：没有恢复记录 → 用户独立调用本工具，按旧逻辑 walk outputDir
	return forensics.BuildAndWrite(outputDir, c)
}

// VerifyCustody 校验保管链
func (a *App) VerifyCustody(outputDir string) ([]string, error) {
	problems, err := forensics.VerifyCustody(outputDir)
	if err != nil {
		return nil, err
	}
	out := make([]string, 0, len(problems))
	for _, p := range problems {
		out = append(out, p.Error())
	}
	return out, nil
}

// LookupVirusTotal 用户自带 API key 查 hash
func (a *App) LookupVirusTotal(sha256Hex, apiKey string) (*forensics.VTReport, error) {
	c := forensics.NewVTClient(apiKey)
	ctx, cancel := context.WithTimeout(a.ctx, 30*time.Second)
	defer cancel()
	return c.LookupHash(ctx, sha256Hex)
}

// LoadNSRLDatabase 载入 NSRL 良性 hash 列表
func (a *App) LoadNSRLDatabase(path string) (int, error) {
	db, err := forensics.LoadNSRLFromFile(path)
	if err != nil {
		return 0, err
	}
	a.mu.Lock()
	a.nsrlDB = db
	a.mu.Unlock()
	return db.Size(), nil
}

// IsKnownBenign 已载入的 NSRL 库里 hash 是否为已知良性
func (a *App) IsKnownBenign(sha256Hex string) bool {
	a.mu.Lock()
	db := a.nsrlDB
	a.mu.Unlock()
	if db == nil {
		return false
	}
	return db.IsKnownBenign(sha256Hex)
}
