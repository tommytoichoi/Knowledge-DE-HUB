// Command admin provisions the first account using hidden terminal password input.
package main

import (
	"fmt"
	"os"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/app"
)

func main() {
	if err := app.RunAdmin(os.Args[1:], os.Stdin, os.Stderr); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
