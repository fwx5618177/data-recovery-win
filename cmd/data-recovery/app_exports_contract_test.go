package appcore

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// TestAppExportedIPCMethodsIntact 锁住 Wails 暴露给前端的全部导出方法集合，
// 防止拆分 app.go 或后续重构意外删除/重命名 IPC 方法导致前端调用失败。
func TestAppExportedIPCMethodsIntact(t *testing.T) {
	expected := []string{
		"AndroidDumpPartitionAndScan",
		"AndroidIsRooted",
		"AndroidListPartitions",
		"ApplyPendingUpdate",
		"BackupInstallCommand",
		"BuildCustody",
		"CancelAndroidDump",
		"CancelDiskDump",
		"CancelFindDuplicateImages",
		"CancelIOSBackup",
		"CancelMTPPull",
		"CancelPTPPull",
		"CancelParallelScan",
		"CancelPendingUpdate",
		"CheckForUpdate",
		"ConfirmExit",
		"DeleteFile",
		"DetectRAIDArrays",
		"DiscardSession",
		"DiscoverCloudSyncRoots",
		"DiscoverIOSBackups",
		"DiscoverNASServices",
		"DownloadUpdate",
		"DumpDisk",
		"ExportDFXML",
		"ExportDiagnosticBundle",
		"ExportRecoveryReport",
		"ExportTimeline",
		"FindDuplicateImages",
		"FindMountedRemoteImages",
		"GetAppVersion",
		"GetBadSectors",
		"GetDrives",
		"GetEncryptedReaderCacheStats",
		"GetFreeSpace",
		"GetLastRecoveryRecords",
		"GetPendingUpdate",
		"GetScanResults",
		"IOSDirectCheck",
		"IOSListDevices",
		"IOSPair",
		"IOSTriggerBackupAndScan",
		"InspectAndroidBackup",
		"InstallADBViaWinget",
		"InstallTesseractViaWinget",
		"IsAdmin",
		"IsKnownBenign",
		"IsSystemDrive",
		"ListAPFSSnapshots",
		"ListShadowCopies",
		"LoadLastSession",
		"LoadNSRLDatabase",
		"LookupVirusTotal",
		"MTPCheck",
		"MTPListDevices",
		"MTPPullDirectoryAndScan",
		"MinimizeWindow",
		"NFSListExports",
		"OCRCancelSearch",
		"OCRDeleteLanguage",
		"OCRDownloadLanguage",
		"OCRImage",
		"OCRListLanguages",
		"OCRSearch",
		"OCRSearchDirectory",
		"OCRStatus",
		"OpenDiskPermissionSettings",
		"OpenFolder",
		"PTPCheck",
		"PTPListDevices",
		"PTPPullAllAndScan",
		"ParallelScanDrives",
		"Platform",
		"QueryDiskHealth",
		"QuerySEDStatus",
		"ReadFilePreview",
		"RecoverGPTPartitions",
		"RequestAdminElevation",
		"ResumeLastScan",
		"RetryFailedRecovery",
		"SMBListShares",
		"ScanCloudForBackups",
		"ScanEncryptedVolumes",
		"ScheduleBackup",
		"SelectAndroidBackup",
		"SelectDirectory",
		"SelectFile",
		"SelectImageFile",
		"SelectImageSavePath",
		"SelectOutputDir",
		"ShowInFolder",
		"StartAndroidBackupScan",
		"StartIOSBackupScan",
		"StartNFSScan",
		"StartParallelScanDrives",
		"StartRAIDScan",
		"StartRecovery",
		"StartRecoveryEx",
		"StartRecoveryWithOptions",
		"StartSMBScan",
		"StartScan",
		"StartScanWithOptions",
		"StopAndroidBackupScan",
		"StopIOSBackupScan",
		"StopNASScan",
		"StopRecovery",
		"StopScan",
		"SuggestNetworkMount",
		"SummarizeBitLockerProtectors",
		"UnlockBitLockerAndScan",
		"UnlockBitLockerWithMemoryImage",
		"UnlockFileVaultVolume",
		"UnlockLUKSAndScan",
		"UnlockVeraCryptAndScan",
		"UnlockVeraCryptAndScanWithPIM",
		"UnlockVeraCryptAutoAndScan",
		"UnlockVeraCryptSystemEncryptionAndScan",
		"UnscheduleBackup",
		"ValidateOutputDir",
		"VerifyCustody",
	}

	appType := reflect.TypeOf(&App{})
	for _, name := range expected {
		if _, ok := appType.MethodByName(name); !ok {
			t.Errorf("*App 缺少导出方法 %s", name)
		}
	}
	if got := appType.NumMethod(); got < len(expected) {
		t.Errorf("*App 导出方法数 = %d，少于预期 %d", got, len(expected))
	}
}

// TestAppCoreFilesStayModular 防止 cmd/data-recovery/ 再次膨胀为单文件巨无霸。
func TestAppCoreFilesStayModular(t *testing.T) {
	const maxLines = 1000
	entries, err := os.ReadDir(".")
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".go") || strings.HasSuffix(e.Name(), "_test.go") {
			continue
		}
		data, err := os.ReadFile(filepath.Join(".", e.Name()))
		if err != nil {
			t.Fatalf("read %s: %v", e.Name(), err)
		}
		lines := strings.Count(string(data), "\n")
		if lines > maxLines {
			t.Errorf("%s 有 %d 行，超过模块化上限 %d 行，请按职责拆分", e.Name(), lines, maxLines)
		}
	}
}
