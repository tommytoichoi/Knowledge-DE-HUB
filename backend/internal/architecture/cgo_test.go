package architecture_test

import (
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// The Docker image builds these commands with CGO_ENABLED=0 (small static
// binaries). DuckDB needs cgo, so none of them may import it, not even through
// another package. `go list -deps` prints every package a command links.
func TestPureGoCommandsDoNotLinkDuckDB(t *testing.T) {
	_, file, _, _ := runtime.Caller(0)
	backend := filepath.Join(filepath.Dir(file), "..", "..")
	cmd := exec.Command("go", "list", "-deps", "./cmd/migrate", "./cmd/admin", "./cmd/ingest")
	cmd.Dir = backend
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("go list: %v\n%s", err, out)
	}
	for _, pkg := range strings.Fields(string(out)) {
		if strings.Contains(pkg, "duckdb") {
			t.Errorf("a command built without cgo links %s", pkg)
		}
	}
}
