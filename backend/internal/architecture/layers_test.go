package architecture_test

import (
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
)

// Import rules make the agreed folder boundaries enforceable as modules grow.
// Implementations depend on contracts; controllers never construct repositories.
func TestModuleLayerDependencies(t *testing.T) {
	_, file, _, _ := runtime.Caller(0)
	root := filepath.Join(filepath.Dir(file), "..", "modules")
	err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		parts := strings.Split(filepath.ToSlash(rel), "/")
		if len(parts) < 3 {
			return nil
		}
		layer := parts[1]
		repositoryImpl := layer == "repository" && parts[2] == "impl"
		source, err := parser.ParseFile(token.NewFileSet(), path, nil, parser.ImportsOnly)
		if err != nil {
			return err
		}
		for _, spec := range source.Imports {
			dependency, err := strconv.Unquote(spec.Path.Value)
			if err != nil {
				return err
			}
			persistence := strings.Contains(dependency, "/platform/dbgen") || strings.Contains(dependency, "/platform/postgres") || strings.HasPrefix(dependency, "github.com/jackc/pgx/") ||
				strings.Contains(dependency, "/platform/duckdb") || dependency == "database/sql"
			if persistence && !repositoryImpl {
				t.Errorf("%s: only repository/impl may import persistence dependency %s", rel, dependency)
			}
			modulePath := "/backend/internal/modules/"
			_, target, internal := strings.Cut(dependency, modulePath)
			if !internal {
				continue
			}
			targetParts := strings.Split(target, "/")
			if len(targetParts) < 2 {
				continue
			}
			targetLayer := targetParts[1]
			concreteImpl := strings.Contains(target, "/impl")
			if layer == "controller" && (targetLayer == "repository" || concreteImpl) {
				t.Errorf("%s: controller must use service contracts, got %s", rel, dependency)
			}
			if layer == "service" && (targetLayer == "controller" || (targetLayer == "repository" && concreteImpl)) {
				t.Errorf("%s: service must not depend on controller or concrete repository, got %s", rel, dependency)
			}
			if (layer == "entity" || layer == "enum" || layer == "dto") && targetLayer != "entity" && targetLayer != "enum" && targetLayer != "dto" {
				t.Errorf("%s: data types must not import executable layers, got %s", rel, dependency)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}
