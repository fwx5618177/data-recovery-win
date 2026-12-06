package appcore

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// TestCIWorkflowsUseGoModVersion 确保所有 GitHub Actions workflow 均通过
// go-version-file: go.mod 读取 Go 版本，避免 go.mod 升级后 CI 仍停留在旧版本。
func TestCIWorkflowsUseGoModVersion(t *testing.T) {
	root := filepath.Join("..", "..")
	workflowDir := filepath.Join(root, ".github", "workflows")
	entries, err := os.ReadDir(workflowDir)
	if err != nil {
		t.Fatalf("read workflows dir: %v", err)
	}

	setupGoCount := 0
	for _, entry := range entries {
		if entry.IsDir() || (!strings.HasSuffix(entry.Name(), ".yml") && !strings.HasSuffix(entry.Name(), ".yaml")) {
			continue
		}
		path := filepath.Join(workflowDir, entry.Name())
		data, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("read %s: %v", path, err)
		}
		lines := strings.Split(string(data), "\n")
		for i, line := range lines {
			if !strings.Contains(line, "actions/setup-go") {
				continue
			}
			setupGoCount++
			foundGoVersionFile := false
			for j := i + 1; j < len(lines) && j <= i+6; j++ {
				trimmed := strings.TrimSpace(lines[j])
				if strings.HasPrefix(trimmed, "- ") {
					break
				}
				if strings.HasPrefix(trimmed, "go-version:") {
					t.Errorf("%s:%d 硬编码了 %q，请改用 go-version-file: go.mod", entry.Name(), j+1, trimmed)
				}
				if trimmed == "go-version-file: go.mod" {
					foundGoVersionFile = true
				}
			}
			if !foundGoVersionFile {
				t.Errorf("%s:%d actions/setup-go 缺少 go-version-file: go.mod", entry.Name(), i+1)
			}
		}
	}
	if setupGoCount == 0 {
		t.Fatal("未在 .github/workflows 中找到任何 actions/setup-go")
	}
}

// TestReleaseWorkflowLdflagsTargetsExist 校验 release.yml 中所有 -X <pkg>.<var>=
// 注入目标在源码中真实存在，防止包重命名后 ldflags 静默失效。
func TestReleaseWorkflowLdflagsTargetsExist(t *testing.T) {
	root := filepath.Join("..", "..")
	releasePath := filepath.Join(root, ".github", "workflows", "release.yml")
	data, err := os.ReadFile(releasePath)
	if err != nil {
		t.Fatalf("read release.yml: %v", err)
	}

	re := regexp.MustCompile(`-X\s+([a-zA-Z0-9_./-]+)\.([a-zA-Z_][a-zA-Z0-9_]*)=`)
	matches := re.FindAllStringSubmatch(string(data), -1)
	if len(matches) == 0 {
		t.Fatal("release.yml 中未找到任何 -X ldflags 目标")
	}

	for _, m := range matches {
		pkgPath, varName := m[1], m[2]
		if pkgPath == "main" {
			t.Errorf("release.yml 使用了 -X main.%s，但 main 包仅含入口包装，请指向实际定义包（如 data-recovery/cmd/data-recovery.%s）", varName, varName)
			continue
		}
		relDir := strings.TrimPrefix(pkgPath, "data-recovery/")
		pkgDir := filepath.Join(root, filepath.FromSlash(relDir))
		if !packageDefinesStringVar(t, pkgDir, varName) {
			t.Errorf("release.yml -X %s.%s 在目录 %s 中找不到对应的包级变量声明", pkgPath, varName, pkgDir)
		}
	}
}

func packageDefinesStringVar(t *testing.T, dir, varName string) bool {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("read package dir %s: %v", dir, err)
	}
	fset := token.NewFileSet()
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".go") || strings.HasSuffix(e.Name(), "_test.go") {
			continue
		}
		f, err := parser.ParseFile(fset, filepath.Join(dir, e.Name()), nil, 0)
		if err != nil {
			t.Fatalf("parse %s: %v", e.Name(), err)
		}
		for _, decl := range f.Decls {
			gd, ok := decl.(*ast.GenDecl)
			if !ok || gd.Tok != token.VAR {
				continue
			}
			for _, spec := range gd.Specs {
				vs, ok := spec.(*ast.ValueSpec)
				if !ok {
					continue
				}
				for _, name := range vs.Names {
					if name.Name == varName {
						return true
					}
				}
			}
		}
	}
	return false
}
