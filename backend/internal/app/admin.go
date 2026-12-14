package app

import (
	"bytes"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
	userservice "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/service"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/config"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
	"golang.org/x/term"
)

// RunAdmin accepts no password flags or environment variables. Hidden terminal
// input keeps credentials out of shell history and process arguments.
func RunAdmin(args []string, in *os.File, out io.Writer) error {
	if len(args) > 0 && args[0] == "set-plan" {
		return runSetPlan(args[1:], out)
	}
	if len(args) == 0 || args[0] != "create-user" {
		return errors.New("usage: admin create-user --email EMAIL --name NAME --role admin|user")
	}
	flags := flag.NewFlagSet("create-user", flag.ContinueOnError)
	flags.SetOutput(out)
	email := flags.String("email", "", "account email")
	name := flags.String("name", "", "display name")
	role := flags.String("role", "user", "admin or user")
	if err := flags.Parse(args[1:]); err != nil {
		return err
	}
	if flags.NArg() != 0 || *email == "" || *name == "" {
		return errors.New("--email and --name are required; passwords are entered at the prompt")
	}
	if *role != "admin" && *role != "user" {
		return errors.New("--role must be admin or user")
	}
	if !term.IsTerminal(int(in.Fd())) {
		return errors.New("interactive terminal required for hidden password entry")
	}
	fmt.Fprint(out, "Password: ")
	plain, err := term.ReadPassword(int(in.Fd()))
	fmt.Fprintln(out)
	if err != nil {
		return err
	}
	defer clear(plain)
	fmt.Fprint(out, "Confirm password: ")
	confirm, err := term.ReadPassword(int(in.Fd()))
	fmt.Fprintln(out)
	if err != nil {
		return err
	}
	defer clear(confirm)
	if !bytes.Equal(plain, confirm) {
		return errors.New("passwords do not match")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	pool, err := postgres.NewPostgresPool(ctx, config.Load().DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	user, err := NewUserService(pool).CreateUser(ctx, userservice.CreateUserInput{Email: *email, Name: *name, Role: enum.Role(*role), Password: plain})
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "Created %s account %s (%s)\n", user.Role, user.Email, user.ID)
	return nil
}
