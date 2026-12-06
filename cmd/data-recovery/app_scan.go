package appcore

import (
	"context"
	"fmt"
	"sync"
	"time"

	wailsRuntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"data-recovery/internal/disk"
	"data-recovery/internal/parallel"
	"data-recovery/internal/recovery"
	"data-recovery/internal/session"
	"data-recovery/internal/types"
)

// ============================================================
// 扫描
// ============================================================

// StartScan 开始扫描指定驱动器
// drivePath: 驱动器路径（如 \\.\PhysicalDrive0）
// mode: 扫描模式（quick / deep / full），为空时默认使用 full
func (a *App) StartScan(drivePath string, mode string) error {
	return a.startScanInternal(drivePath, mode, false)
}

// StartScanWithOptions 启动扫描，支持取证模式开关。
//
// includeDeletedPartitions=true 会在 NTFS / exFAT / FAT 上启用全盘 brute-force 扫描
// 找已删除/丢失的分区。代价：每个支持的 FS 多读一遍全盘 IO（125GB U 盘 ≈ 多 1-2 小时）。
// 使用场景：被盗笔记本被重装系统后救回原数据 / 司法取证 / R-Studio "Deleted partition recovery" 同款流程。
//
// 健康盘走默认 StartScan 即可，速度快得多。
func (a *App) StartScanWithOptions(drivePath string, mode string, includeDeletedPartitions bool) error {
	return a.startScanInternal(drivePath, mode, includeDeletedPartitions)
}

func (a *App) startScanInternal(drivePath, mode string, includeDeletedPartitions bool) error {
	// v2.8.17 Issue 2 修复：用户体验"点停止 → 立刻换盘 → 启动失败 已有任务"。
	// 根因：Stop() 是异步的（cancel ctx + 让 goroutine 自己退），用户能在
	// goroutine 真正退出前再次点开始。之前粗暴报错"已有任务正在执行"。
	//
	// 现在的策略：检测到还有扫描在跑 → 自动调一次 Stop() + 等最多 5 秒它退出。
	// 用户既然已经显式点了"开始扫描"，意图很明确 = 放弃旧的开新的。
	a.mu.Lock()
	if a.engine.IsScanning() {
		a.mu.Unlock()
		appLogger.Info("检测到上一次扫描尚在退出过程中，自动 Stop + 等待")
		a.engine.Stop()
		// 轮询等待 goroutine 真正退出
		deadline := time.Now().Add(5 * time.Second)
		for time.Now().Before(deadline) {
			if !a.engine.IsScanning() {
				break
			}
			time.Sleep(100 * time.Millisecond)
		}
		if a.engine.IsScanning() {
			return fmt.Errorf("上一个扫描任务还在停止中（IO 卡死？），请等 10 秒后重试")
		}
	} else {
		a.mu.Unlock()
	}

	if mode == "" {
		mode = string(types.ScanFull)
	}

	// 记录上下文
	a.mu.Lock()
	a.currentDrive = types.DriveInfo{Path: drivePath}
	a.currentMode = mode
	a.mu.Unlock()

	a.scanSnapshotMu.Lock()
	a.scanProgress = types.ScanProgress{}
	a.scanFiles = nil
	a.scanActive = true
	a.scanSnapshotMu.Unlock()

	appLogger.Info("开始扫描", "drive", drivePath, "mode", mode, "forensic", includeDeletedPartitions)

	// 定义进度回调：同步更新本地快照以便持久化
	// 关键：合并而不是覆盖。TotalBytes 一旦从底层（disk reader / carver）拿到，后续
	// dispatcher 只关心 phase/percent/CurrentFile，不会重设 TotalBytes —— 用 merge
	// 保留它，避免前端"0 B / 0 B"显示。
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

	// 在后台启动扫描，同时起会话持久化协程 + 进度心跳
	stopPersist := make(chan struct{})
	go a.persistLoop(stopPersist)

	stopHeartbeat := make(chan struct{})
	go a.emitScanHeartbeat(stopHeartbeat, time.Now())

	// v2.8.25: 用 "registered" channel 同步等扫描 goroutine 真正进入 ScanWithOptions
	// 的临界区（设好 scanCancel/scanDone）才返回。否则用户点开始后立刻点停止，
	// IPC 序列是 StartScan→return→StopScan→engine.Stop()，engine.Stop 看到 done=nil
	// 返回 no-op，扫描 goroutine 之后才登记 —— 之后没人能取消它，扫描一路跑到底。
	// 这是用户报的"取消扫描后依然在执行"的最后一条隐蔽路径。
	registered := make(chan struct{})
	go func() {
		// engine.ScanWithOptions 第一件事是抢 mu 设 scanCancel/scanDone/scanning。
		// 我们没法直接 hook 到那个时刻，只能 poll IsScanning。在自旋上限内一旦
		// 看到 scanning=true，登记完成。
		go func() {
			for i := 0; i < 500; i++ {
				if a.engine.IsScanning() {
					close(registered)
					return
				}
				time.Sleep(2 * time.Millisecond)
			}
			// 1 秒还没启动起来 —— 异常路径（Open 失败、reader nil 等），也 close
			// 让外层不死等
			close(registered)
		}()

		result, err := a.engine.ScanWithOptions(drivePath, types.ScanOptions{
			Mode:                     types.ScanMode(mode),
			IncludeDeletedPartitions: includeDeletedPartitions,
		}, callbacks)
		close(stopPersist)
		close(stopHeartbeat)

		a.scanSnapshotMu.Lock()
		a.scanActive = false
		a.scanSnapshotMu.Unlock()

		if err != nil {
			appLogger.Warn("扫描出错", "err", err)
			a.emitScanError(err.Error())
			return
		}
		appLogger.Info("扫描结果已发送", "files", len(result.Files))

		// 扫描完成后也存一次快照（completed = true），用户下次打开可以看到上次的结果
		a.saveSnapshot(true)

		a.emitScanCompleted(result)
	}()

	// 等扫描注册完成（最多 1s），确保后续 StopScan 能看到 scanCancel/scanDone
	<-registered

	return nil
}

// StopScan 停止当前正在执行的扫描任务
func (a *App) StopScan() {
	appLogger.Info("正在停止扫描")
	a.engine.Stop()
}

// GetScanResults 获取当前扫描结果
func (a *App) GetScanResults() *types.ScanResult {
	return a.engine.Results()
}

// ReadFilePreview 读取指定 fileID 在源盘上的前 maxBytes 字节，供前端做图片预览。
// 返回的 []byte 在 Wails JSON 传输层会自动被 base64 编码为字符串。
// 建议仅对 category=image 的文件调用，调用者自行根据扩展名拼 data URL。
func (a *App) ReadFilePreview(fileID string, maxBytes int) ([]byte, error) {
	if fileID == "" {
		return nil, fmt.Errorf("文件 ID 为空")
	}
	return a.engine.ReadFilePreview(fileID, maxBytes)
}

// ============================================================
// 会话恢复
// ============================================================

// LoadLastSession 返回上次未完成的扫描快照，供前端提示"是否恢复上次扫描结果"。
// 没有会话或解析失败时返回 (nil, nil)。
func (a *App) LoadLastSession() (*session.Snapshot, error) {
	if a.store == nil {
		return nil, nil
	}
	return a.store.Load()
}

// DiscardSession 清除上次的会话（用户选"不恢复"时调用）。
func (a *App) DiscardSession() error {
	if a.store == nil {
		return nil
	}
	return a.store.Clear()
}

// ResumeLastScan 从上次会话的断点继续扫描（跳过已扫的 carver 偏移）。
//
// 前端在 WelcomePage 点"从断点继续"按钮时调用：
//  1. 读 LastSession 拿到 drivePath / mode / carverResumeOffset
//  2. SetResumeCarverOffset 告诉 engine 起点
//  3. StartScan 启动新扫描，engine.runCarverScan 自动消费该 offset
//
// NTFS / exFAT / FAT / ext / APFS / HFS+ 阶段会重跑（相对 carver 耗时很短）；
// 主要目的是省掉 carver 的几小时全盘读。
func (a *App) ResumeLastScan() error {
	if a.store == nil {
		return fmt.Errorf("会话存储未初始化")
	}
	snap, err := a.store.Load()
	if err != nil || snap == nil {
		return fmt.Errorf("未找到可恢复的扫描会话")
	}
	if snap.DrivePath == "" {
		return fmt.Errorf("会话中源盘路径缺失")
	}
	if snap.CarverResumeOffset > 0 {
		a.engine.SetResumeCarverOffset(snap.CarverResumeOffset)
		appLogger.Info("断点续扫", "drive", snap.DrivePath, "resumeOffset", snap.CarverResumeOffset)
	}
	mode := snap.Mode
	if mode == "" {
		mode = string(types.ScanFull)
	}
	return a.StartScan(snap.DrivePath, mode)
}

// persistLoop 扫描进行中周期性保存 metadata 快照 + 每 N 文件 Compact 一次 log。
//
// v2.8.50 重构（彻底 O(1) per file 持久化）：
//   - 文件主体走 session log append（在 OnFileFound batcher 的 emit 闭包里完成）
//   - persistLoop 只写 metadata（progress / drivePath / carverOffset）—— O(1) 写,
//     跟 N 无关
//   - 每 ~5000 文件做一次 Compact 把 log 合并进 snapshot —— 摊销 O(1)/文件
//
// 之前 v2.8.49 已经把全量 Save 间隔从 5s 自适应放宽到 60s（≥5K 文件场景），
// 但单次仍是 O(N) 序列化。新设计干掉这个 O(N)：
//
// | N=7K 场景 | v2.8.49 (O(N) per call) | v2.8.50 (O(1) per file) |
// |-----------|------------------------|------------------------|
// | 49h 扫描累计写入 | ~7 GB (3K 次 × 2.5MB) | ~5 MB (7K 行 × 350B + 1 compact) |
// | 写入压力 | 40 KB/s 均值 | 0.03 KB/s 均值 |
//
// 实际本机 SSD 上影响可忽略，但避免任何场景下"持久化反压扫描线程"。
func (a *App) persistLoop(stop <-chan struct{}) {
	if a.store == nil {
		return
	}
	const compactEveryNFiles = 5000
	lastCompactCount := 0
	for {
		select {
		case <-stop:
			return
		case <-time.After(5 * time.Second):
			a.saveMetadataSnapshot(false)
			a.scanSnapshotMu.Lock()
			n := len(a.scanFiles)
			a.scanSnapshotMu.Unlock()
			if n-lastCompactCount >= compactEveryNFiles {
				if err := a.store.Compact(); err != nil {
					appLogger.Warn("compact session log 失败（不影响 scan）", "err", err)
				} else {
					lastCompactCount = n
				}
			}
		}
	}
}

// saveMetadataSnapshot 写 progress / drive / mode / carver offset 等元数据。
// **不再** 把 scanFiles 序列化（那些走 AppendFiles → log）。O(1) 写盘。
//
// completed=true 时强制 Compact 一次 → snapshot.json 包含所有文件，
// 用户重启后 Load 立刻拿到完整记录无需 replay 大 log。
func (a *App) saveMetadataSnapshot(completed bool) {
	if a.store == nil {
		return
	}

	a.scanSnapshotMu.Lock()
	progress := a.scanProgress
	a.scanSnapshotMu.Unlock()

	a.mu.Lock()
	drive := a.currentDrive
	mode := a.currentMode
	a.mu.Unlock()

	snap := session.Snapshot{
		DrivePath:          drive.Path,
		DriveLabel:         drive.Name,
		Mode:               mode,
		Progress:           progress,
		Files:              nil, // 文件主体已经 / 将通过 AppendFiles 进 log
		Completed:          completed,
		CarverResumeOffset: a.engine.CurrentCarverOffset(),
	}
	if err := a.store.Save(snap); err != nil {
		appLogger.Warn("保存会话快照失败", "err", err)
	}
	if completed {
		// 扫描完整结束：log 合并进 snapshot，下次 Load 不用 replay
		if err := a.store.Compact(); err != nil {
			appLogger.Warn("完成扫描 compact log 失败", "err", err)
		}
	}
}

// saveSnapshot 保留名字让老调用者继续 work；委托到 metadata-only 版本。
// 关闭应用 (shutdown) 也走这条 → 强制 flush batcher 的 pending 文件后写元数据。
func (a *App) saveSnapshot(completed bool) {
	// 先 flush 文件 batch 到 log（否则最后几十个文件丢）
	if a.fileFoundBatcher != nil {
		a.fileFoundBatcher.Flush()
	}
	a.saveMetadataSnapshot(completed)
}

// flushSessionIfActive 在关机时兜底写一次。
func (a *App) flushSessionIfActive() {
	a.scanSnapshotMu.Lock()
	active := a.scanActive
	a.scanSnapshotMu.Unlock()
	if active {
		a.saveSnapshot(false)
	}
}

// ParallelScanDrives 多盘并行扫描（**同步阻塞**版，CLI / 测试用）。
//
// 前端不要直接用这个 —— 它在 wails IPC 上会卡住 UI 线程几分钟到几小时。
// 前端走 StartParallelScanDrives 异步版。
//
// jobs 里每项是 {drivePath, mode}；最多 maxParallel 个同时跑。
// 进度通过 parallel:diskStart / parallel:diskProgress / parallel:fileFound / parallel:diskDone 事件流推送。
func (a *App) ParallelScanDrives(jobs []parallel.DiskJob, maxParallel int) []parallel.JobResult {
	cb := parallel.ScanCallback{
		OnDiskStart: func(j parallel.DiskJob) {
			wailsRuntime.EventsEmit(a.ctx, "parallel:diskStart", j)
		},
		OnDiskProgress: func(j parallel.DiskJob, p types.ScanProgress) {
			wailsRuntime.EventsEmit(a.ctx, "parallel:diskProgress", map[string]any{
				"drive": j.DrivePath, "progress": p,
			})
		},
		OnFileFound: func(j parallel.DiskJob, f *types.RecoveredFile) {
			wailsRuntime.EventsEmit(a.ctx, "parallel:fileFound", map[string]any{
				"drive": j.DrivePath, "file": f,
			})
		},
		OnDiskDone: func(res parallel.JobResult) {
			wailsRuntime.EventsEmit(a.ctx, "parallel:diskDone", res)
		},
	}
	return parallel.ScanMultiple(a.ctx, jobs, maxParallel, cb)
}

// StartParallelScanDrives 给 GUI 用的"启动多盘并行扫描"异步入口（v2.8.5）。
//
// 立刻返回 nil；扫描在后台 goroutine 跑，进度通过事件流推前端：
//   - "parallel:diskStart"    {drivePath, mode}
//   - "parallel:diskProgress" {drive, progress: ScanProgress}
//   - "parallel:fileFound"    {drive, file}
//   - "parallel:diskDone"     {drivePath, result, err}
//   - "parallel:allDone"      {results: []JobResult}   ← 新增，所有盘扫完
//
// 同时只允许一个 multi-disk 任务在跑：再调一次会先 cancel 旧的。
func (a *App) StartParallelScanDrives(jobs []parallel.DiskJob, maxParallel int) error {
	if len(jobs) == 0 {
		return fmt.Errorf("没有要扫描的盘")
	}
	if maxParallel <= 0 {
		maxParallel = 1
	}

	a.parallelMu.Lock()
	if a.parallelCancel != nil {
		a.parallelCancel()
	}
	ctx, cancel := context.WithCancel(a.ctx)
	a.parallelCancel = cancel
	a.parallelMu.Unlock()

	go func() {
		defer func() {
			a.parallelMu.Lock()
			a.parallelCancel = nil
			a.parallelMu.Unlock()
		}()

		// v2.8.38 perf: 给 parallel:fileFound 加 per-disk 节流 + 批量 emit。
		//
		// 之前每个文件命中都 emit 一次（10 万文件 = 10 万次 IPC），并且 payload
		// 里塞整个 RecoveredFile 结构 —— 但前端 OnFileFound 只是 filesFound++
		// 计数，**完全不读 file 字段**。纯浪费带宽。
		//
		// 新策略：
		//   - 每盘维护待发 delta + lastEmit；每 100ms OR 累计 50 文件触发一次 emit
		//   - payload 改为 {drive, delta}（小 int），不再塞 RecoveredFile 结构
		//   - OnDiskDone 时刷一次剩余 delta；如果还没出过 diskDone 兜底有 diskProgress
		//     携带 progress.filesFound
		//
		// 前端配合：FileFound handler 读 p.delta 累加（旧版 +1，新版 +delta）。
		type fileBatch struct {
			delta    int
			lastEmit time.Time
		}
		var batchMu sync.Mutex
		batches := make(map[string]*fileBatch)
		flushFileBatch := func(drive string, force bool) {
			batchMu.Lock()
			b, ok := batches[drive]
			if !ok {
				batchMu.Unlock()
				return
			}
			if !force && b.delta < 50 && time.Since(b.lastEmit) < 100*time.Millisecond {
				batchMu.Unlock()
				return
			}
			delta := b.delta
			b.delta = 0
			b.lastEmit = time.Now()
			batchMu.Unlock()
			if delta > 0 {
				wailsRuntime.EventsEmit(a.ctx, "parallel:fileFound", map[string]any{
					"drive": drive,
					"delta": delta,
				})
			}
		}

		cb := parallel.ScanCallback{
			OnDiskStart: func(j parallel.DiskJob) {
				batchMu.Lock()
				batches[j.DrivePath] = &fileBatch{lastEmit: time.Now()}
				batchMu.Unlock()
				wailsRuntime.EventsEmit(a.ctx, "parallel:diskStart", j)
			},
			OnDiskProgress: func(j parallel.DiskJob, p types.ScanProgress) {
				wailsRuntime.EventsEmit(a.ctx, "parallel:diskProgress", map[string]any{
					"drive": j.DrivePath, "progress": p,
				})
			},
			OnFileFound: func(j parallel.DiskJob, f *types.RecoveredFile) {
				batchMu.Lock()
				b, ok := batches[j.DrivePath]
				if !ok {
					b = &fileBatch{lastEmit: time.Now()}
					batches[j.DrivePath] = b
				}
				b.delta++
				batchMu.Unlock()
				flushFileBatch(j.DrivePath, false)
			},
			OnDiskDone: func(res parallel.JobResult) {
				flushFileBatch(res.DrivePath, true) // 收尾必发剩余 delta
				// 序列化 err 让前端能拿到字符串
				payload := map[string]any{
					"drivePath": res.DrivePath,
					"result":    res.Result,
				}
				if res.Err != nil {
					payload["error"] = res.Err.Error()
				}
				wailsRuntime.EventsEmit(a.ctx, "parallel:diskDone", payload)
			},
		}
		results := parallel.ScanMultiple(ctx, jobs, maxParallel, cb)
		// 序列化所有结果并发 allDone
		serialized := make([]map[string]any, 0, len(results))
		for _, r := range results {
			item := map[string]any{
				"drivePath": r.DrivePath,
				"result":    r.Result,
			}
			if r.Err != nil {
				item["error"] = r.Err.Error()
			}
			serialized = append(serialized, item)
		}
		wailsRuntime.EventsEmit(a.ctx, "parallel:allDone", serialized)
	}()
	return nil
}

// CancelParallelScan 让正在跑的 StartParallelScanDrives 立刻退出（用户关 modal / 点取消）
func (a *App) CancelParallelScan() {
	a.parallelMu.Lock()
	defer a.parallelMu.Unlock()
	if a.parallelCancel != nil {
		a.parallelCancel()
		a.parallelCancel = nil
	}
}

// GetBadSectors 返回最近一次扫描中 ResilientReader 跳过的坏扇区列表。
// Engine.Scan 现在自动包 ResilientReader → 用户不用管；前端可直接展示。
func (a *App) GetBadSectors() []disk.BadSector {
	if bs := a.engine.BadSectors(); bs != nil {
		return bs
	}
	return []disk.BadSector{}
}

// EncryptedReaderCacheStatsResp 给前端的统一返回（即便没缓存也带 Active 字段）
type EncryptedReaderCacheStatsResp struct {
	Active bool            `json:"active"` // false = 当前扫描非加密卷或无缓存
	Stats  disk.CacheStats `json:"stats"`
}

// GetEncryptedReaderCacheStats 返回加密卷扫描的 sector 缓存命中率快照。
//
// 给 UI 显示"BitLocker / LUKS / VeraCrypt 卷扫描缓存命中率 87%"，让用户
// 直观看到优化生效。Active=false 时表示当前扫描不是加密卷链路，前端应隐藏该面板。
//
// 数据是 Engine 实时维护的，扫描中可定期 poll 看变化。
func (a *App) GetEncryptedReaderCacheStats() EncryptedReaderCacheStatsResp {
	stats, ok := a.engine.EncryptedReaderCacheStats()
	return EncryptedReaderCacheStatsResp{Active: ok, Stats: stats}
}
