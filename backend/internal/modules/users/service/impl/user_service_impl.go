package impl

import (
	"context"
	"net/mail"
	"strings"
	"unicode/utf8"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/service"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/password"
)

type UserServiceImpl struct{ repo repository.UserRepository }

var _ service.UserService = (*UserServiceImpl)(nil)

func NewUserService(repo repository.UserRepository) *UserServiceImpl {
	return &UserServiceImpl{repo: repo}
}

func (s *UserServiceImpl) CreateUser(ctx context.Context, in service.CreateUserInput) (entity.User, error) {
	in.Email, in.Name = strings.TrimSpace(in.Email), strings.TrimSpace(in.Name)
	v := apperr.NewValidation()
	address, err := mail.ParseAddress(in.Email)
	if err != nil || address.Address != in.Email || len(in.Email) > 254 {
		v.Add("email", "enter a valid email address")
	}
	if utf8.RuneCountInString(in.Name) < 1 || utf8.RuneCountInString(in.Name) > 100 {
		v.Add("name", "name must contain 1 to 100 characters")
	}
	if in.Role != enum.RoleAdmin && in.Role != enum.RoleUser {
		v.Add("role", "role must be admin or user")
	}
	if !utf8.Valid(in.Password) || utf8.RuneCount(in.Password) < 10 || len(in.Password) > 72 {
		v.Add("password", "password must contain at least 10 characters and at most 72 UTF-8 bytes")
	}
	if err := v.Err(); err != nil {
		return entity.User{}, err
	}
	hash, err := password.Hash(in.Password)
	if err != nil {
		return entity.User{}, err
	}
	return s.repo.Create(ctx, repository.CreateUserParams{Email: in.Email, Name: in.Name, Role: in.Role, PasswordHash: &hash})
}
func (s *UserServiceImpl) GetByID(ctx context.Context, id string) (entity.User, error) {
	return s.repo.GetByID(ctx, id)
}
func (s *UserServiceImpl) GetByEmail(ctx context.Context, email string) (entity.User, error) {
	return s.repo.GetByEmail(ctx, email)
}
