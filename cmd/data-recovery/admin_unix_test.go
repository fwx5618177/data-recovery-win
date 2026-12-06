//go:build !windows

package appcore

import (
	"strings"
	"testing"
)

func TestBuildMacAdminScriptQuotesPathsWithSpaces(t *testing.T) {
	script := buildMacAdminScript("/Applications/Data Recovery.app/Contents/MacOS/DataRecovery", []string{"--flag", "a'b"})
	if !strings.Contains(script, "with administrator privileges") {
		t.Fatalf("missing administrator privileges clause: %s", script)
	}
	if !strings.Contains(script, "DATA_RECOVERY_NO_AUTO_SUDO=1") {
		t.Fatalf("missing recursion guard env: %s", script)
	}
	if !strings.Contains(script, `'/Applications/Data Recovery.app/Contents/MacOS/DataRecovery'`) {
		t.Fatalf("path with spaces not shell-quoted: %s", script)
	}
	// shellQuote turns a'b -> 'a'\''b', and appleQuote escapes \ -> \\
	if !strings.Contains(script, `'a'\\''b'`) {
		t.Fatalf("embedded single quote not escaped for AppleScript+shell: %s", script)
	}
}
