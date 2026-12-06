package appcore

import (
	"reflect"
	"strings"
	"testing"
)

// 本文件锁住 appcore 包私有 IPC DTO 的 JSON 字段名契约，
// 防止 Go 字段漏写 json tag 导致前端读到 undefined 或 PascalCase 漂移。
// 其余跨包 IPC DTO 契约测试在 tests/dtocontract/contract_test.go。
func TestMainPackageIPCDTOsHaveJSONTags(t *testing.T) {
	type sample struct {
		name string
		val  interface{}
	}
	samples := []sample{
		{"GPTPartitionInfo", GPTPartitionInfo{}},
		{"EncryptedVolumeInfo", EncryptedVolumeInfo{}},
		{"APFSSnapshotInfo", APFSSnapshotInfo{}},
		{"DiscoveredNAS", DiscoveredNAS{}},
		{"CloudSyncRootInfo", CloudSyncRootInfo{}},
		{"CloudBackupFinding", CloudBackupFinding{}},
		{"MTPDeviceInfo", MTPDeviceInfo{}},
		{"MTPStatus", MTPStatus{}},
		{"AndroidPartitionInfo", AndroidPartitionInfo{}},
		{"PTPStatus", PTPStatus{}},
		{"PTPDeviceInfo", PTPDeviceInfo{}},
		{"IOSDirectStatus", IOSDirectStatus{}},
		{"IOSDeviceInfo", IOSDeviceInfo{}},
		{"EncryptedReaderCacheStatsResp", EncryptedReaderCacheStatsResp{}},
		{"RAIDScanRequest", RAIDScanRequest{}},
	}

	for _, s := range samples {
		typ := reflect.TypeOf(s.val)
		for i := 0; i < typ.NumField(); i++ {
			f := typ.Field(i)
			if !f.IsExported() {
				continue
			}
			tag, ok := f.Tag.Lookup("json")
			if !ok {
				t.Errorf("%s.%s 缺 json tag —— 前端会读到 undefined。"+
					"Go field %q → JS expected %q",
					s.name, f.Name, f.Name,
					strings.ToLower(string(f.Name[0]))+f.Name[1:])
				continue
			}
			tagName := strings.SplitN(tag, ",", 2)[0]
			if tagName == "" || tagName == "-" {
				continue
			}
			if tagName[0] >= 'A' && tagName[0] <= 'Z' {
				t.Errorf("%s.%s 的 json tag 是 PascalCase %q —— 前端约定 camelCase",
					s.name, f.Name, tagName)
			}
		}
	}
}
