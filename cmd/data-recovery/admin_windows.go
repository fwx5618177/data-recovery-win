//go:build windows

package appcore

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"

	"data-recovery/internal/logging"
)

var adminLogger = logging.L().With("component", "admin")

var (
	modShell32        = windows.NewLazySystemDLL("shell32.dll")
	procShellExecuteW = modShell32.NewProc("ShellExecuteW")
)

// isWindowsAdmin 检查当前进程是否以管理员权限运行
func isWindowsAdmin() bool {
	var sid *windows.SID

	// 创建 BUILTIN\Administrators 组的 SID
	err := windows.AllocateAndInitializeSid(
		&windows.SECURITY_NT_AUTHORITY,
		2,
		windows.SECURITY_BUILTIN_DOMAIN_RID,
		windows.DOMAIN_ALIAS_RID_ADMINS,
		0, 0, 0, 0, 0, 0,
		&sid,
	)
	if err != nil {
		adminLogger.Warn("无法分配 SID", "err", err)
		return false
	}
	defer windows.FreeSid(sid)

	// 检查当前进程的 token 是否属于管理员组
	token := windows.Token(0)
	isMember, err := token.IsMember(sid)
	if err != nil {
		adminLogger.Warn("检查管理员权限失败", "err", err)
		return false
	}

	return isMember
}

// isUnixRoot 在 Windows 平台上不适用，始终返回 false
func isUnixRoot() bool {
	return false
}

// ensureAdminPrivileges 在 Windows 上默认请求 UAC 提权。
// 返回 true 表示已成功拉起新的管理员进程，当前进程应立即退出。
func ensureAdminPrivileges() (bool, error) {
	if isWindowsAdmin() {
		return false, nil
	}

	exePath, err := os.Executable()
	if err != nil {
		return false, fmt.Errorf("获取当前程序路径失败: %w", err)
	}

	workDir := filepath.Dir(exePath)
	verbPtr, err := windows.UTF16PtrFromString("runas")
	if err != nil {
		return false, fmt.Errorf("构建 UAC 动作失败: %w", err)
	}
	exePtr, err := windows.UTF16PtrFromString(exePath)
	if err != nil {
		return false, fmt.Errorf("构建可执行文件路径失败: %w", err)
	}
	argsPtr, err := windows.UTF16PtrFromString(joinWindowsArgs(os.Args[1:]))
	if err != nil {
		return false, fmt.Errorf("构建启动参数失败: %w", err)
	}
	dirPtr, err := windows.UTF16PtrFromString(workDir)
	if err != nil {
		return false, fmt.Errorf("构建工作目录失败: %w", err)
	}

	result, _, callErr := procShellExecuteW.Call(
		0,
		uintptr(unsafe.Pointer(verbPtr)),
		uintptr(unsafe.Pointer(exePtr)),
		uintptr(unsafe.Pointer(argsPtr)),
		uintptr(unsafe.Pointer(dirPtr)),
		uintptr(windows.SW_NORMAL),
	)
	if result <= 32 {
		if callErr != windows.Errno(0) {
			return false, fmt.Errorf("请求管理员权限失败: %w", callErr)
		}
		return false, fmt.Errorf("请求管理员权限失败，ShellExecuteW 返回码: %d", result)
	}

	return true, nil
}

// requestAdminElevation 由用户在 UI 中点击「立即授权提权」触发 UAC 提权。
func requestAdminElevation() (bool, error) {
	return ensureAdminPrivileges()
}

// openDiskPermissionSettings 在 Windows 上打开系统隐私与安全设置页。
func openDiskPermissionSettings() error {
	// #nosec G204 — 固定系统 URI，无用户输入
	cmd := exec.Command("cmd", "/c", "start", "", "ms-settings:privacy")
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("打开 Windows 系统设置失败: %w", err)
	}
	return nil
}

func joinWindowsArgs(args []string) string {
	if len(args) == 0 {
		return ""
	}

	quoted := make([]string, 0, len(args))
	for _, arg := range args {
		if arg == "" {
			quoted = append(quoted, `""`)
			continue
		}

		escaped := strings.ReplaceAll(arg, `"`, `\"`)
		if strings.ContainsAny(escaped, " \t\n\"") {
			quoted = append(quoted, `"`+escaped+`"`)
		} else {
			quoted = append(quoted, escaped)
		}
	}

	return strings.Join(quoted, " ")
}
