package appcore

import (
	"context"
	"fmt"
	"time"

	wailsRuntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"data-recovery/internal/netfs"
	"data-recovery/internal/recovery"
	"data-recovery/internal/types"
)

// SuggestNetworkMount 给定 smb:// / nfs:// / iscsi:// URL 返回挂载步骤
func (a *App) SuggestNetworkMount(url string) []netfs.MountAdvice {
	return netfs.SuggestMount(url)
}

// FindMountedRemoteImages 扫 /Volumes / /mnt 找已挂载远程盘里的镜像
func (a *App) FindMountedRemoteImages() []string {
	return netfs.FindMountedRemoteImages()
}

// ====================================================================
// NAS 发现 / 连接 / 扫描（Batch 2）
// ====================================================================

// DiscoveredNAS 前端 UI 展示用的简化视图（不暴露 net.IP 等内部类型）
type DiscoveredNAS struct {
	Kind     string `json:"kind"` // "smb" | "nfs" | "afp"
	Host     string `json:"host"`
	IP       string `json:"ip"`
	Port     uint16 `json:"port"`
	Instance string `json:"instance"`
}

// DiscoverNASServices 在局域网用 mDNS 查找 SMB / NFS / AFP 服务。
// timeout 秒单位；UI 可以传 3-5 秒。
func (a *App) DiscoverNASServices(timeoutSecs int) []DiscoveredNAS {
	if timeoutSecs <= 0 || timeoutSecs > 30 {
		timeoutSecs = 3
	}
	ctx, cancel := context.WithTimeout(a.ctx, time.Duration(timeoutSecs)*time.Second)
	defer cancel()

	svcs, err := netfs.DiscoverNAS(ctx, time.Duration(timeoutSecs)*time.Second)
	if err != nil {
		appLogger.Warn("mDNS NAS 发现失败", "err", err)
		return nil
	}
	out := make([]DiscoveredNAS, 0, len(svcs))
	for _, s := range svcs {
		ip := ""
		if s.IP != nil {
			ip = s.IP.String()
		}
		out = append(out, DiscoveredNAS{
			Kind:     string(s.Kind),
			Host:     s.Host,
			IP:       ip,
			Port:     s.Port,
			Instance: s.Instance,
		})
	}
	return out
}

// SMBListShares 试连 SMB server 并列出 share 名（不扫描文件）。
// UI 里的"连接 → 让我先看有哪些共享"步骤。返回的 []string 给前端展示选择列表。
func (a *App) SMBListShares(host string, port int, user, password, domain string) ([]string, error) {
	ctx, cancel := context.WithTimeout(a.ctx, 30*time.Second)
	defer cancel()

	sess, err := netfs.DialSMB(ctx, netfs.SMBScanConfig{
		Host: host, Port: port, User: user, Password: password, Domain: domain,
	})
	if err != nil {
		return nil, err
	}
	defer sess.Close()
	return sess.ListShares()
}

// NFSListExports 连 NFS server 并列出 export 点。
// 多数家用 NAS 开启了 EXPORT；企业 NFS 常关闭，此时会报错，用户需手动填 export 路径。
func (a *App) NFSListExports(host string, nfsPort, mountPort, uid, gid uint32) ([]string, error) {
	ctx, cancel := context.WithTimeout(a.ctx, 30*time.Second)
	defer cancel()

	sess, err := netfs.DialNFSSession(ctx, netfs.NFSScanConfig{
		Host: host, NFSPort: nfsPort, MountPort: mountPort, UID: uid, GID: gid,
	})
	if err != nil {
		return nil, err
	}
	defer sess.Close()
	return sess.ListExports(ctx)
}

// SMBScanRequestWails SMB 扫描的参数（从 UI 过来）
type SMBScanRequestWails struct {
	Host     string   `json:"host"`
	Port     int      `json:"port"`
	User     string   `json:"user"`
	Password string   `json:"password"`
	Domain   string   `json:"domain"`
	Shares   []string `json:"shares"`
	MaxDepth int      `json:"maxDepth"`
	MaxFiles int      `json:"maxFiles"`
}

// StartSMBScan 后台启动 SMB 扫描，通过 scan:progress / scan:fileFound 事件流式推送结果。
// 与盘扫描复用同一套事件契约，前端不用特殊处理。
func (a *App) StartSMBScan(req SMBScanRequestWails) error {
	a.mu.Lock()
	if a.engine.IsScanning() {
		a.mu.Unlock()
		return fmt.Errorf("已有扫描任务正在进行")
	}
	a.mu.Unlock()

	go func() {
		ctx, cancel := context.WithCancel(context.Background())
		a.mu.Lock()
		a.smbScanCancel = cancel
		a.mu.Unlock()
		defer cancel()

		_, err := a.engine.ScanSMBShare(
			ctx,
			recovery.SMBScanRequest{
				Host: req.Host, Port: req.Port,
				User: req.User, Password: req.Password, Domain: req.Domain,
				Shares: req.Shares, MaxDepth: req.MaxDepth, MaxFiles: req.MaxFiles,
			},
			func(p types.ScanProgress) {
				wailsRuntime.EventsEmit(a.ctx, "scan:progress", p)
			},
			func(f *types.RecoveredFile) {
				a.emitFileFoundBatched(f)
			},
		)
		if err != nil {
			appLogger.Warn("SMB 扫描出错", "err", err)
			a.emitScanError(err.Error())
			return
		}
		result := a.engine.Results()
		a.emitScanCompleted(result)
	}()
	return nil
}

// NFSScanRequestWails NFS 扫描参数
type NFSScanRequestWails struct {
	Host      string   `json:"host"`
	NFSPort   uint32   `json:"nfsPort"`
	MountPort uint32   `json:"mountPort"`
	UID       uint32   `json:"uid"`
	GID       uint32   `json:"gid"`
	Exports   []string `json:"exports"`
	MaxDepth  int      `json:"maxDepth"`
	MaxFiles  int      `json:"maxFiles"`
}

// StartNFSScan 后台启动 NFS v3 扫描。
func (a *App) StartNFSScan(req NFSScanRequestWails) error {
	a.mu.Lock()
	if a.engine.IsScanning() {
		a.mu.Unlock()
		return fmt.Errorf("已有扫描任务正在进行")
	}
	a.mu.Unlock()

	go func() {
		ctx, cancel := context.WithCancel(context.Background())
		a.mu.Lock()
		a.nfsScanCancel = cancel
		a.mu.Unlock()
		defer cancel()

		_, err := a.engine.ScanNFSExport(
			ctx,
			recovery.NFSScanRequest{
				Host: req.Host, NFSPort: req.NFSPort, MountPort: req.MountPort,
				UID: req.UID, GID: req.GID,
				Exports: req.Exports, MaxDepth: req.MaxDepth, MaxFiles: req.MaxFiles,
			},
			func(p types.ScanProgress) {
				wailsRuntime.EventsEmit(a.ctx, "scan:progress", p)
			},
			func(f *types.RecoveredFile) {
				a.emitFileFoundBatched(f)
			},
		)
		if err != nil {
			appLogger.Warn("NFS 扫描出错", "err", err)
			a.emitScanError(err.Error())
			return
		}
		result := a.engine.Results()
		a.emitScanCompleted(result)
	}()
	return nil
}

// StopNASScan 取消正在进行的 SMB/NFS 扫描。
func (a *App) StopNASScan() {
	a.mu.Lock()
	smbC := a.smbScanCancel
	nfsC := a.nfsScanCancel
	a.smbScanCancel = nil
	a.nfsScanCancel = nil
	a.mu.Unlock()
	if smbC != nil {
		smbC()
	}
	if nfsC != nil {
		nfsC()
	}
}
